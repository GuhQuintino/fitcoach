import React, { useState, useEffect, useRef } from 'react';
import InstallVideoModal from './InstallVideoModal';
import {
    copyTextWithFallback,
    getCurrentPwaBrowserInfo,
    type PwaBrowserInfo,
} from '../../utils/pwaBrowser';

const InstallTutorial: React.FC = () => {
    const [isOpen, setIsOpen] = useState(false);
    const [isVideoOpen, setIsVideoOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const [browserInfo, setBrowserInfo] = useState<PwaBrowserInfo>(() =>
        getCurrentPwaBrowserInfo()
    );
    const [selectedPlatform, setSelectedPlatform] = useState<'android' | 'ios'>(() =>
        getCurrentPwaBrowserInfo().isIOS ? 'ios' : 'android'
    );
    const triggerRef = useRef<HTMLButtonElement>(null);
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    const modalRef = useRef<HTMLDivElement>(null);
    const wasOpenRef = useRef(false);

    useEffect(() => {
        const info = getCurrentPwaBrowserInfo();
        setBrowserInfo(info);
        if (info.isIOS) {
            setSelectedPlatform('ios');
        } else {
            setSelectedPlatform('android');
        }
    }, []);

    useEffect(() => {
        if (isOpen) {
            wasOpenRef.current = true;
            const timer = setTimeout(() => {
                closeButtonRef.current?.focus();
            }, 50);
            return () => clearTimeout(timer);
        } else if (wasOpenRef.current) {
            triggerRef.current?.focus();
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (isVideoOpen) return;

            if (e.key === 'Escape') {
                setIsOpen(false);
                return;
            }

            if (e.key === 'Tab') {
                if (!modalRef.current) return;
                const focusableElements = modalRef.current.querySelectorAll<HTMLElement>(
                    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
                );
                if (focusableElements.length === 0) return;

                const firstElement = focusableElements[0];
                const lastElement = focusableElements[focusableElements.length - 1];

                if (e.shiftKey) {
                    if (document.activeElement === firstElement) {
                        lastElement.focus();
                        e.preventDefault();
                    }
                } else {
                    if (document.activeElement === lastElement) {
                        firstElement.focus();
                        e.preventDefault();
                    }
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, isVideoOpen]);

    const handleCopyLink = async () => {
        const url = typeof window !== 'undefined' ? window.location.origin : '';
        const ok = await copyTextWithFallback(url);
        if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 3000);
        }
    };

    const steps = {
        android: [
            {
                icon: 'more_vert',
                text: 'Na barra superior do Chrome, toque nos três pontos "⋮" no canto superior direito.',
            },
            {
                icon: 'install_mobile',
                text: 'Toque em "Instalar app" ou "Adicionar à tela inicial".',
            },
            {
                icon: 'add_to_home_screen',
                text: 'Confirme em "Instalar" e o ícone aparecerá na sua tela inicial.',
            },
        ],
        ios: [
            {
                icon: 'ios_share',
                text: 'Na barra inferior do Safari, toque em "•••" e depois em "Compartilhar" (ou diretamente no ícone de compartilhar no iOS 18).',
            },
            {
                icon: 'add_box',
                text: 'Role a lista para baixo e toque em "Adicionar à Tela de Início".',
            },
            {
                icon: 'add_to_home_screen',
                text: 'Mantenha "Abrir como App da Web" ativado e toque em "Adicionar" no canto superior direito.',
            },
        ],
    };

    const currentSteps = selectedPlatform === 'ios' ? steps.ios : steps.android;
    const showNonTargetBrowserWarning =
        (selectedPlatform === 'ios' && browserInfo.needsOpenInSafari) ||
        (selectedPlatform === 'android' && browserInfo.needsOpenInChrome);
    const targetBrowserLabel = selectedPlatform === 'ios' ? 'Safari' : 'Chrome';
    const selectedDeviceLabel = selectedPlatform === 'ios' ? 'iPhone' : 'Android';

    const triggerSubtitle = browserInfo.isIOS
        ? 'Tutorial + Vídeo para iPhone'
        : browserInfo.isAndroid
          ? 'Tutorial + Vídeo para Android'
          : 'Tutorial + Vídeo de Instalação';

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setIsOpen(true)}
                aria-label="Abrir tutorial de instalação do aplicativo PWA"
                className="w-full min-h-[44px] flex items-center justify-between p-4 hover:bg-slate-50 dark:hover:bg-slate-700/50 rounded-2xl transition-all motion-reduce:transition-none group border border-slate-100 dark:border-slate-700/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
            >
                <div className="flex items-center gap-4">
                    <div className="p-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center">
                        <span className="material-symbols-rounded" aria-hidden="true">
                            download_for_offline
                        </span>
                    </div>
                    <div className="text-left">
                        <span className="font-bold text-slate-700 dark:text-slate-200 block">
                            Baixar Aplicativo
                        </span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider">
                            {triggerSubtitle}
                        </span>
                    </div>
                </div>
                <span
                    className="material-symbols-rounded text-slate-400 group-hover:translate-x-1 motion-reduce:group-hover:translate-x-0 transition-transform"
                    aria-hidden="true"
                >
                    chevron_right
                </span>
            </button>

            {isOpen && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Tutorial de instalação do aplicativo"
                    className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6"
                >
                    <div
                        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
                        onClick={() => setIsOpen(false)}
                    />

                    <div
                        ref={modalRef}
                        className="relative w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-slate-800 rounded-[2.5rem] shadow-2xl animate-in fade-in zoom-in duration-300 motion-reduce:animate-none"
                    >
                        <div className="p-6 sm:p-8">
                            <div className="flex items-center justify-between mb-6">
                                <div className="flex items-center gap-3">
                                    <div className="w-12 h-12 bg-emerald-500 rounded-2xl flex items-center justify-center shadow-lg shadow-emerald-500/20">
                                        <span
                                            className="material-symbols-rounded text-white text-2xl"
                                            aria-hidden="true"
                                        >
                                            install_mobile
                                        </span>
                                    </div>
                                    <div>
                                        <h3 className="font-display text-xl font-black text-slate-900 dark:text-white leading-tight">
                                            Instalar App
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 font-bold uppercase tracking-widest">
                                            Passos para {selectedDeviceLabel}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    ref={closeButtonRef}
                                    type="button"
                                    onClick={() => setIsOpen(false)}
                                    aria-label="Fechar tutorial de instalação"
                                    className="min-w-[44px] min-h-[44px] p-2 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded-xl text-slate-500 dark:text-slate-400 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors"
                                >
                                    <span className="material-symbols-rounded" aria-hidden="true">
                                        close
                                    </span>
                                </button>
                            </div>

                            {/* Platform Toggle */}
                            <div
                                role="tablist"
                                aria-label="Selecionar sistema operacional"
                                className="grid grid-cols-2 gap-1.5 p-1 mb-6 bg-slate-100 dark:bg-slate-900/70 rounded-2xl border border-slate-200/70 dark:border-slate-700/70"
                            >
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={selectedPlatform === 'ios'}
                                    onClick={() => setSelectedPlatform('ios')}
                                    className={`min-h-[40px] rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                                        selectedPlatform === 'ios'
                                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                    }`}
                                >
                                    <span className="material-symbols-rounded text-base" aria-hidden="true">
                                        phone_iphone
                                    </span>
                                    iPhone
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={selectedPlatform === 'android'}
                                    onClick={() => setSelectedPlatform('android')}
                                    className={`min-h-[40px] rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                                        selectedPlatform === 'android'
                                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                                    }`}
                                >
                                    <span className="material-symbols-rounded text-base" aria-hidden="true">
                                        phone_android
                                    </span>
                                    Android
                                </button>
                            </div>

                            {/* Video CTA & Non-Target Browser Warning (iPhone & Android) */}
                            <div className="mb-6 space-y-3">
                                {showNonTargetBrowserWarning && (
                                    <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 space-y-2.5">
                                        <div className="flex items-start gap-2.5">
                                            <span
                                                className="material-symbols-rounded text-amber-600 dark:text-amber-400 text-lg shrink-0 mt-0.5"
                                                aria-hidden="true"
                                            >
                                                warning
                                            </span>
                                            <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                                                Você abriu fora do {targetBrowserLabel}. Copie o link e
                                                abra no {targetBrowserLabel} para instalar.
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={handleCopyLink}
                                            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                                        >
                                            <span
                                                className="material-symbols-rounded text-base"
                                                aria-hidden="true"
                                            >
                                                {copied ? 'check_circle' : 'content_copy'}
                                            </span>
                                            <span>{copied ? 'Link copiado!' : 'Copiar link'}</span>
                                        </button>
                                    </div>
                                )}

                                <button
                                    type="button"
                                    onClick={() => setIsVideoOpen(true)}
                                    aria-label={`Assistir vídeo passo a passo de instalação no ${selectedDeviceLabel}`}
                                    className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-primary/10 dark:bg-primary/15 hover:bg-primary/15 dark:hover:bg-primary/25 border border-primary/25 text-primary dark:text-sky-300 font-bold text-sm flex items-center justify-between gap-3 transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                        <span
                                            className="material-symbols-rounded text-xl shrink-0"
                                            aria-hidden="true"
                                        >
                                            play_circle
                                        </span>
                                        <span className="truncate">
                                            Assistir vídeo passo a passo (40s)
                                        </span>
                                    </span>
                                    <span
                                        className="material-symbols-rounded text-lg shrink-0"
                                        aria-hidden="true"
                                    >
                                        chevron_right
                                    </span>
                                </button>
                            </div>

                            <div className="space-y-5">
                                {currentSteps.map((step, index) => (
                                    <div key={index} className="flex gap-4 group">
                                        <div className="flex flex-col items-center">
                                            <div className="w-10 h-10 rounded-full bg-slate-50 dark:bg-slate-700 flex items-center justify-center text-primary font-black border border-slate-100 dark:border-slate-600 group-hover:scale-110 motion-reduce:group-hover:scale-100 transition-transform">
                                                {index + 1}
                                            </div>
                                            {index < currentSteps.length - 1 && (
                                                <div className="w-0.5 flex-1 bg-slate-100 dark:bg-slate-700 my-2" />
                                            )}
                                        </div>
                                        <div className="flex-1 pt-1 pb-3">
                                            <div className="flex items-center gap-2 mb-1.5">
                                                <span
                                                    className="material-symbols-rounded text-slate-500 dark:text-slate-400 text-lg"
                                                    aria-hidden="true"
                                                >
                                                    {step.icon}
                                                </span>
                                                <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest">
                                                    Passo {index + 1}
                                                </span>
                                            </div>
                                            <p className="text-slate-800 dark:text-slate-200 font-bold text-sm leading-relaxed">
                                                {step.text}
                                            </p>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="mt-6 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                                <p className="text-[11px] text-slate-600 dark:text-slate-400 text-center leading-relaxed">
                                    Após adicionar, o ícone do{' '}
                                    <strong className="text-slate-800 dark:text-slate-200">
                                        FitCoach Pro
                                    </strong>{' '}
                                    aparecerá junto com seus outros aplicativos.
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                aria-label="Entendi e fechar tutorial"
                                className="w-full min-h-[44px] mt-5 py-4 bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-black rounded-2xl shadow-xl active:scale-95 transition-all motion-reduce:transition-none text-sm uppercase tracking-widest flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
                            >
                                Entendi
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <InstallVideoModal
                isOpen={isVideoOpen}
                onClose={() => setIsVideoOpen(false)}
                browserInfo={browserInfo}
                platform={selectedPlatform}
            />
        </>
    );
};

export default React.memo(InstallTutorial);
