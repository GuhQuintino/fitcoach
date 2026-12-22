import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    copyTextWithFallback,
    getCurrentPwaBrowserInfo,
    type PwaBrowserInfo,
} from '../../utils/pwaBrowser';

export const IOS_INSTALL_VIDEO_SRC = '/videos/tutorial-instalar-iphone.mp4';
export const IOS_INSTALL_SAFARI_CHAPTER_SECONDS = 14.0;
export const ANDROID_INSTALL_VIDEO_SRC = '/videos/tutorial-instalar-android.mp4';
export const ANDROID_INSTALL_CHROME_CHAPTER_SECONDS = 14.0;

export type InstallVideoPlatform = 'ios' | 'android';

interface InstallVideoModalProps {
    isOpen: boolean;
    onClose: () => void;
    browserInfo?: PwaBrowserInfo;
    platform?: InstallVideoPlatform;
}

const formatChapterTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const InstallVideoModal: React.FC<InstallVideoModalProps> = ({
    isOpen,
    onClose,
    browserInfo: browserInfoProp,
    platform: platformProp,
}) => {
    const videoRef = useRef<HTMLVideoElement>(null);
    const closeButtonRef = useRef<HTMLButtonElement>(null);
    const [copied, setCopied] = useState(false);
    const [activeChapter, setActiveChapter] = useState<'start' | 'browser'>('start');

    const browserInfo = useMemo(
        () => browserInfoProp ?? getCurrentPwaBrowserInfo(),
        [browserInfoProp]
    );

    const videoPlatform: InstallVideoPlatform =
        platformProp ?? (browserInfo.isAndroid ? 'android' : 'ios');
    const isAndroidVideo = videoPlatform === 'android';

    const videoSrc = isAndroidVideo ? ANDROID_INSTALL_VIDEO_SRC : IOS_INSTALL_VIDEO_SRC;
    const browserChapterSeconds = isAndroidVideo
        ? ANDROID_INSTALL_CHROME_CHAPTER_SECONDS
        : IOS_INSTALL_SAFARI_CHAPTER_SECONDS;
    const targetBrowserName = isAndroidVideo ? 'Chrome' : 'Safari';
    const deviceLabel = isAndroidVideo ? 'Android' : 'iPhone';

    const needsExternalBrowserWarning = isAndroidVideo
        ? browserInfo.needsOpenInChrome
        : browserInfo.needsOpenInSafari;

    const externalBrowserLabel =
        browserInfo.inAppBrowserName && browserInfo.inAppBrowserName !== 'navegador interno'
            ? browserInfo.inAppBrowserName
            : isAndroidVideo
              ? browserInfo.nonChromeAndroidBrowserName
              : browserInfo.nonSafariIOSBrowserName;

    const appUrl = useMemo(() => {
        if (typeof window === 'undefined') return 'https://fitcoach-five.vercel.app';
        return window.location.origin;
    }, []);

    useEffect(() => {
        if (!isOpen) {
            const video = videoRef.current;
            if (video) {
                video.pause();
                try {
                    video.currentTime = 0;
                } catch {
                    // Ignore seek errors before metadata is loaded
                }
            }
            setActiveChapter('start');
            setCopied(false);
            return;
        }

        setActiveChapter('start');

        const focusTimer = setTimeout(() => {
            closeButtonRef.current?.focus();
        }, 50);

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                onClose();
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => {
            clearTimeout(focusTimer);
            window.removeEventListener('keydown', handleKeyDown, true);
            const video = videoRef.current;
            if (video) {
                video.pause();
                try {
                    video.currentTime = 0;
                } catch {
                    // Ignore seek errors on unmount
                }
            }
        };
    }, [isOpen, onClose, videoPlatform]);

    const handleCopyLink = async () => {
        const ok = await copyTextWithFallback(appUrl);
        if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 3000);
        }
    };

    const handleJumpToChapter = (chapter: 'start' | 'browser') => {
        const targetTime = chapter === 'browser' ? browserChapterSeconds : 0;
        setActiveChapter(chapter);
        const video = videoRef.current;
        if (!video) return;

        const seekAndPlay = () => {
            try {
                video.currentTime = targetTime;
            } catch {
                // Ignore if browser rejects immediate seek before metadata
            }
            video.play().catch(() => {
                // Autoplay may be blocked without audio gesture; user can tap play
            });
        };

        if (video.readyState >= 1) {
            seekAndPlay();
        } else {
            const onLoaded = () => {
                video.removeEventListener('loadedmetadata', onLoaded);
                seekAndPlay();
            };
            video.addEventListener('loadedmetadata', onLoaded);
            video.load();
        }
    };

    const handleTimeUpdate = () => {
        const video = videoRef.current;
        if (!video) return;
        const nextChapter =
            video.currentTime >= browserChapterSeconds - 0.5 ? 'browser' : 'start';
        if (nextChapter !== activeChapter) {
            setActiveChapter(nextChapter);
        }
    };

    if (!isOpen) return null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-video-modal-title"
            className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-6"
        >
            <div
                className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm animate-fade-in motion-reduce:animate-none"
                onClick={onClose}
            />

            <div className="relative z-10 w-full max-w-md max-h-[94dvh] overflow-y-auto bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl border border-slate-200/80 dark:border-slate-700/80 p-4 sm:p-5 animate-scale-up motion-reduce:animate-none">
                {/* Header */}
                <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-primary/10 dark:bg-primary/20 text-primary flex items-center justify-center shrink-0">
                            <span className="material-symbols-rounded text-xl" aria-hidden="true">
                                play_circle
                            </span>
                        </div>
                        <div className="min-w-0">
                            <h3
                                id="install-video-modal-title"
                                className="font-display text-base sm:text-lg font-black text-slate-900 dark:text-white leading-tight truncate"
                            >
                                Como instalar no {deviceLabel}
                            </h3>
                            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                Vídeo rápido passo a passo (40s)
                            </p>
                        </div>
                    </div>

                    <button
                        ref={closeButtonRef}
                        type="button"
                        onClick={onClose}
                        aria-label={`Fechar vídeo tutorial de instalação no ${deviceLabel}`}
                        className="min-w-[44px] min-h-[44px] p-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
                    >
                        <span className="material-symbols-rounded" aria-hidden="true">
                            close
                        </span>
                    </button>
                </div>

                {/* Smart In-App / Non-Target Browser Warning Banner */}
                {needsExternalBrowserWarning && (
                    <div
                        role="status"
                        className="mb-3 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-700/60 flex flex-col gap-2.5"
                    >
                        <div className="flex items-start gap-2.5">
                            <span
                                className="material-symbols-rounded text-amber-600 dark:text-amber-400 text-lg shrink-0 mt-0.5"
                                aria-hidden="true"
                            >
                                warning
                            </span>
                            <p className="text-xs font-semibold text-amber-900 dark:text-amber-200 leading-snug">
                                Você abriu fora do {targetBrowserName}
                                {externalBrowserLabel ? ` (${externalBrowserLabel})` : ''}. Copie o
                                link abaixo e abra no {targetBrowserName}!
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={handleCopyLink}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs flex items-center justify-center gap-2 transition-all active:scale-[0.98] shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                        >
                            <span className="material-symbols-rounded text-base" aria-hidden="true">
                                {copied ? 'check_circle' : 'content_copy'}
                            </span>
                            <span>{copied ? 'Link copiado!' : 'Copiar link'}</span>
                        </button>
                    </div>
                )}

                {/* 9:16 Responsive Mobile-First Video Player */}
                <div className="max-h-[62vh] sm:max-h-[68vh] aspect-[9/16] mx-auto rounded-2xl overflow-hidden bg-slate-950 shadow-xl border border-slate-200/20 dark:border-slate-700/60">
                    <video
                        key={videoSrc}
                        ref={videoRef}
                        src={videoSrc}
                        controls
                        playsInline
                        preload="metadata"
                        onTimeUpdate={handleTimeUpdate}
                        aria-label={`Vídeo tutorial de como instalar o FitCoach Pro no ${deviceLabel} pelo ${targetBrowserName}`}
                        className="w-full h-full object-contain bg-slate-950"
                    />
                </div>

                {/* Smart Chapter Jump Buttons */}
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                        type="button"
                        onClick={() => handleJumpToChapter('start')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                            activeChapter === 'start'
                                ? 'bg-primary text-white border-primary shadow-sm shadow-primary/25'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                        }`}
                    >
                        <span className="material-symbols-rounded text-base shrink-0" aria-hidden="true">
                            replay
                        </span>
                        <span className="truncate">
                            Do início: WhatsApp → {targetBrowserName} (0:00)
                        </span>
                    </button>

                    <button
                        type="button"
                        onClick={() => handleJumpToChapter('browser')}
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                            activeChapter === 'browser'
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm shadow-emerald-600/25'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                        }`}
                    >
                        <span className="material-symbols-rounded text-base shrink-0" aria-hidden="true">
                            fast_forward
                        </span>
                        <span className="truncate">
                            Já estou no {targetBrowserName} ({formatChapterTime(browserChapterSeconds)})
                        </span>
                    </button>
                </div>

                {/* Discrete Copy Link action when already in target browser */}
                {!needsExternalBrowserWarning && (
                    <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                            Precisa abrir no {targetBrowserName}?
                        </span>
                        <button
                            type="button"
                            onClick={handleCopyLink}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                            <span className="material-symbols-rounded text-sm" aria-hidden="true">
                                {copied ? 'check' : 'content_copy'}
                            </span>
                            <span>{copied ? 'Link copiado!' : 'Copiar link'}</span>
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default React.memo(InstallVideoModal);
