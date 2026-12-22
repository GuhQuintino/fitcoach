import React, { useState, useEffect } from 'react';
import InstallVideoModal from './InstallVideoModal';
import { getCurrentPwaBrowserInfo, type PwaBrowserInfo } from '../../utils/pwaBrowser';

const SNOOZE_STORAGE_KEY = 'fc_pwa_install_dismissed_until';

const PWAInstallPrompt: React.FC = () => {
    const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
    const [showBanner, setShowBanner] = useState(false);
    const [isVideoOpen, setIsVideoOpen] = useState(false);
    const [browserInfo, setBrowserInfo] = useState<PwaBrowserInfo>(() =>
        getCurrentPwaBrowserInfo()
    );

    useEffect(() => {
        const info = getCurrentPwaBrowserInfo();
        setBrowserInfo(info);

        if (info.isStandalone) return;

        // Verifica se o usuário já dispensou este aviso nos últimos 7 dias
        try {
            const dismissedUntil = localStorage.getItem(SNOOZE_STORAGE_KEY);
            if (dismissedUntil && new Date(dismissedUntil).getTime() > Date.now()) {
                return;
            }
        } catch {
            // Ignora falhas de acesso ao storage
        }

        if (info.isIOS || info.isAndroid) {
            setShowBanner(true);
        }

        // Listener nativo do Chrome para instalação no Android
        const handler = (e: any) => {
            e.preventDefault();
            setDeferredPrompt(e);
            setShowBanner(true);
        };

        window.addEventListener('beforeinstallprompt', handler);

        return () => window.removeEventListener('beforeinstallprompt', handler);
    }, []);

    const handleInstallClick = async () => {
        if (!deferredPrompt) return;

        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;

        if (outcome === 'accepted') {
            setShowBanner(false);
        }
        setDeferredPrompt(null);
    };

    const handleDismiss = () => {
        setShowBanner(false);
        try {
            // Adia por 7 dias para não ser invasivo com o usuário
            const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
            localStorage.setItem(SNOOZE_STORAGE_KEY, nextWeek);
        } catch {
            // Ignora erro de storage
        }
    };

    if (!showBanner) return null;

    const subtitle = browserInfo.isIOS
        ? browserInfo.needsOpenInSafari
            ? 'Abra no Safari para instalar — toque em Ver vídeo para o passo a passo.'
            : 'Toque em ••• → Compartilhar → "Adicionar à Tela de Início".'
        : browserInfo.isAndroid
          ? deferredPrompt
              ? 'Acesso rápido com suporte a notificações e offline.'
              : browserInfo.needsOpenInChrome
                ? 'Abra no Chrome para instalar — toque em Ver vídeo para o passo a passo.'
                : 'Toque em ⋮ → "Instalar app" ou veja o passo a passo em vídeo.'
          : 'Acesso rápido com suporte a notificações e offline.';

    const videoPlatform = browserInfo.isAndroid ? 'android' : 'ios';
    const showVideoButton = browserInfo.isIOS || (browserInfo.isAndroid && !deferredPrompt);

    return (
        <>
            <div
                role="region"
                aria-label="Instalação do FitCoach Pro"
                className="bg-slate-900 dark:bg-slate-800 p-4 rounded-2xl shadow-soft border border-white/10 relative overflow-hidden group"
            >
                {/* Elemento decorativo sutil */}
                <div className="absolute -right-4 -top-4 w-24 h-24 bg-white/5 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700 pointer-events-none" />

                <div className="relative z-10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-10 h-10 bg-emerald-500 rounded-xl flex items-center justify-center shadow-md shadow-emerald-500/20 shrink-0">
                            <span className="material-symbols-rounded text-white text-xl" aria-hidden="true">
                                download
                            </span>
                        </div>

                        <div className="min-w-0">
                            <h3 className="text-white font-bold text-sm truncate">
                                Instalar FitCoach Pro
                            </h3>
                            <p className="text-slate-200 text-[11px] leading-snug mt-0.5 line-clamp-2">
                                {subtitle}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {browserInfo.isAndroid && deferredPrompt && (
                            <button
                                type="button"
                                onClick={handleInstallClick}
                                aria-label="Instalar FitCoach Pro agora"
                                className="min-h-[44px] bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-md shadow-emerald-600/30 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 motion-reduce:transition-none"
                            >
                                Instalar
                            </button>
                        )}

                        {showVideoButton && (
                            <button
                                type="button"
                                onClick={() => setIsVideoOpen(true)}
                                aria-label={`Assistir vídeo de como instalar no ${videoPlatform === 'android' ? 'Android' : 'iPhone'}`}
                                className="min-h-[44px] bg-primary hover:bg-sky-400 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 shadow-md shadow-primary/30 flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 motion-reduce:transition-none whitespace-nowrap"
                            >
                                <span className="material-symbols-rounded text-base" aria-hidden="true">
                                    play_circle
                                </span>
                                <span>Ver vídeo</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={handleDismiss}
                            title="Dispensar por 7 dias"
                            aria-label="Dispensar aviso de instalação por 7 dias"
                            className="min-w-[44px] min-h-[44px] text-slate-400 hover:text-white transition-colors flex items-center justify-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                        >
                            <span className="material-symbols-rounded text-lg" aria-hidden="true">
                                close
                            </span>
                        </button>
                    </div>
                </div>
            </div>

            <InstallVideoModal
                isOpen={isVideoOpen}
                onClose={() => setIsVideoOpen(false)}
                browserInfo={browserInfo}
                platform={videoPlatform}
            />
        </>
    );
};

export default React.memo(PWAInstallPrompt);
