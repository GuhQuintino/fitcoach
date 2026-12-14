// utils/restTimerAudioAndNotification.ts

const REST_TIMER_SOUND_STORAGE_KEY = 'fitcoach_rest_timer_sound_enabled';

let sharedAudioCtx: AudioContext | null = null;
let suspendTimerId: ReturnType<typeof setTimeout> | null = null;
let wakeLockSentinel: any = null;

/**
 * Retorna se o som audível do cronômetro de descanso está habilitado.
 * Padrão: `false` (silencioso / só vibração + visual) para garantir zero
 * interferência em música (Spotify, YouTube Music, podcasts) no Android e iOS.
 */
export function isRestTimerSoundEnabled(): boolean {
    try {
        if (typeof localStorage === 'undefined') return false;
        return localStorage.getItem(REST_TIMER_SOUND_STORAGE_KEY) === 'true';
    } catch {
        return false;
    }
}

/**
 * Salva a preferência de som do cronômetro de descanso.
 * Quando desativado, suspende imediatamente qualquer AudioContext aberto.
 */
export function setRestTimerSoundEnabled(enabled: boolean): void {
    try {
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(REST_TIMER_SOUND_STORAGE_KEY, enabled ? 'true' : 'false');
        }
    } catch {
        // Ignora indisponibilidade de storage (ex: navegação privada restrita)
    }

    if (!enabled) {
        stopBackgroundTimerAudio();
    }
}

/**
 * Configura a Audio Session API como 'ambient' (Safari iOS 16.4+)
 * para que eventuais beeps mixem por cima de música em segundo plano sem pausá-la.
 */
function configureAmbientAudioSession(): void {
    try {
        if (typeof navigator !== 'undefined' && 'audioSession' in navigator) {
            const audioSession = (navigator as any).audioSession;
            if (audioSession && audioSession.type !== 'ambient') {
                audioSession.type = 'ambient';
            }
        }
    } catch {
        // Ignora caso o navegador não suporte alteração de audioSession.type
    }
}

function getSharedAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return null;
    configureAmbientAudioSession();
    if (!sharedAudioCtx) {
        sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
}

function scheduleAudioContextSuspend(delayMs: number): void {
    if (suspendTimerId !== null) {
        clearTimeout(suspendTimerId);
        suspendTimerId = null;
    }

    suspendTimerId = setTimeout(() => {
        suspendTimerId = null;
        try {
            if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
                sharedAudioCtx.suspend().catch(() => {});
            }
        } catch {}
    }, delayMs);
}

/**
 * Chamado dentro do gesto do usuário (ao iniciar descanso ou alterar tempo).
 *
 * IMPORTANTE (Zero Interferência com Música):
 * - NÃO usa <audio> HTML5 em loop (keep-alive), pois no Android/iOS isso
 *   toma AUDIOFOCUS_GAIN e pausa/abaixa Spotify, YouTube Music e podcasts.
 * - Com o som desligado (padrão), não inicializa nem resume AudioContext.
 * - Com o som ligado, apenas desbloqueia o AudioContext no gesto do usuário
 *   em modo 'ambient' e o suspende logo em seguida para não segurar foco de áudio
 *   durante a contagem do descanso.
 */
export function unlockAndStartBackgroundTimerAudio(forceSound?: boolean): void {
    const soundEnabled = forceSound ?? isRestTimerSoundEnabled();
    if (!soundEnabled) return;

    try {
        configureAmbientAudioSession();
        const ctx = getSharedAudioContext();
        if (!ctx) return;

        if (ctx.state === 'suspended') {
            ctx.resume()
                .then(() => {
                    // Suspende imediatamente após o unlock para não reter foco de áudio durante o descanso
                    if (ctx.state === 'running') {
                        ctx.suspend().catch(() => {});
                    }
                })
                .catch(() => {});
        } else if (ctx.state === 'running') {
            ctx.suspend().catch(() => {});
        }
    } catch {
        // Ignora falhas em ambientes sem áudio (SSR/testes)
    }
}

/**
 * Suspende o AudioContext compartilhado e limpa timers pendentes de suspensão,
 * liberando imediatamente qualquer foco de áudio no dispositivo.
 */
export function stopBackgroundTimerAudio(): void {
    if (suspendTimerId !== null) {
        clearTimeout(suspendTimerId);
        suspendTimerId = null;
    }

    try {
        if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
            sharedAudioCtx.suspend().catch(() => {});
        }
    } catch {}
}

/**
 * Helper interno para testes unitários resetarem o estado singleton do AudioContext.
 */
export function __resetRestTimerAudioForTests(): void {
    if (suspendTimerId !== null) {
        clearTimeout(suspendTimerId);
        suspendTimerId = null;
    }
    sharedAudioCtx = null;
    wakeLockSentinel = null;
}

/**
 * Alerta de fim de descanso:
 * - Sempre tenta vibração física no aparelho (não interfere em áudio/música).
 * - Se o som do timer estiver DESATIVADO (padrão), não toca nenhum áudio (0% interferência).
 * - Se o som do timer estiver ATIVADO, toca beep curto via Web Audio API (em modo 'ambient')
 *   e suspende o AudioContext logo após o fim dos tons para liberar foco de áudio.
 */
export async function playRestFinishedAlert(forceSound?: boolean): Promise<void> {
    // 1. Vibração física no celular (Android) — não afeta volume de outros apps
    try {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate([300, 120, 300, 120, 450]);
        }
    } catch {}

    const soundEnabled = forceSound ?? isRestTimerSoundEnabled();
    if (!soundEnabled) {
        stopBackgroundTimerAudio();
        return;
    }

    // 2. Web Audio API (apenas quando o aluno habilitou som no timer)
    try {
        configureAmbientAudioSession();
        const ctx = getSharedAudioContext();
        if (!ctx) return;

        if (ctx.state === 'suspended') {
            await ctx.resume();
        }

        const now = ctx.currentTime;
        [0, 0.17, 0.34].forEach((delay, idx) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.frequency.value = idx === 2 ? 1046.5 : 880;
            osc.type = 'sine';
            gain.gain.setValueAtTime(0.85, now + delay);
            gain.gain.exponentialRampToValueAtTime(0.01, now + delay + 0.15);
            osc.start(now + delay);
            osc.stop(now + delay + 0.15);
        });

        // Suspende logo após o término do último tom (~490ms + margem)
        scheduleAudioContextSuspend(650);
    } catch {}
}

/**
 * Alerta de transição para treinos intervalados (HIIT).
 * Respeita a mesma preferência de som silencioso do cronômetro e suspende o AudioContext após tocar.
 */
export async function playWorkoutTransitionBeep(
    type: 'to_work' | 'to_rest' | 'finished',
    forceSound?: boolean
): Promise<void> {
    // Vibração tátil discreta sempre que disponível
    try {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            const pattern = type === 'finished' ? [250, 100, 250, 100, 350] : type === 'to_work' ? [150, 80, 150] : [180];
            navigator.vibrate(pattern);
        }
    } catch {}

    const soundEnabled = forceSound ?? isRestTimerSoundEnabled();
    if (!soundEnabled) return;

    try {
        configureAmbientAudioSession();
        const ctx = getSharedAudioContext();
        if (!ctx) return;

        if (ctx.state === 'suspended') {
            await ctx.resume();
        }

        const now = ctx.currentTime;
        let suspendAfterMs = 450;

        if (type === 'to_work') {
            [0, 0.15].forEach(delay => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.value = 1000;
                osc.type = 'sine';
                gain.gain.setValueAtTime(0.8, now + delay);
                gain.gain.exponentialRampToValueAtTime(0.01, now + delay + 0.1);
                osc.start(now + delay);
                osc.stop(now + delay + 0.1);
            });
            suspendAfterMs = 400;
        } else if (type === 'to_rest') {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.frequency.value = 600;
            osc.type = 'sine';
            gain.gain.setValueAtTime(0.8, now);
            gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
            osc.start(now);
            osc.stop(now + 0.3);
            suspendAfterMs = 450;
        } else if (type === 'finished') {
            [0, 0.2, 0.4].forEach((delay, idx) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.value = 600 + (idx * 200);
                osc.type = 'sine';
                gain.gain.setValueAtTime(0.8, now + delay);
                gain.gain.exponentialRampToValueAtTime(0.01, now + delay + 0.18);
                osc.start(now + delay);
                osc.stop(now + delay + 0.18);
            });
            suspendAfterMs = 750;
        }

        scheduleAudioContextSuspend(suspendAfterMs);
    } catch {}
}

/**
 * Solicita permissão de notificação e agenda a notificação no Service Worker.
 * Envia `silent: true` por padrão (quando o som está desligado) para que o sistema
 * operacional não abaixe nem pause a música em execução.
 */
export async function scheduleServiceWorkerRestNotification(
    endTimeMs: number,
    label: string = 'Descanso',
    soundEnabled?: boolean
): Promise<void> {
    if (typeof window === 'undefined') return;

    const shouldPlaySound = soundEnabled ?? isRestTimerSoundEnabled();

    try {
        const notifApi = typeof Notification !== 'undefined' ? Notification : (typeof window !== 'undefined' ? (window as any).Notification : null);
        if (notifApi && notifApi.permission === 'default') {
            await notifApi.requestPermission().catch(() => {});
        }

        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.ready;
            reg.active?.postMessage({
                type: 'SCHEDULE_REST_TIMER',
                endTime: endTimeMs,
                title: 'FitCoach Pro — Descanso Finalizado! 💪',
                body: `${label} concluído! Hora de iniciar a próxima série.`,
                url: window.location.pathname,
                silent: !shouldPlaySound
            });
        }
    } catch {}
}

export async function cancelServiceWorkerRestNotification(): Promise<void> {
    stopBackgroundTimerAudio();
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    try {
        const reg = await navigator.serviceWorker.ready;
        reg.active?.postMessage({ type: 'CANCEL_REST_TIMER' });
        const notifications = await reg.getNotifications({ tag: 'fitcoach-rest-timer' });
        notifications.forEach(n => n.close());
    } catch {}
}

/**
 * Dispara a notificação imediatamente na barra superior do celular via Service Worker.
 * Quando `silent: true` (padrão sem som), omite `vibrate` da NotificationOptions
 * (conforme W3C spec, `silent: true` + `vibrate` dispara TypeError) para evitar
 * audio ducking no Android/iOS.
 */
export async function triggerImmediateRestNotification(
    label: string = 'Descanso',
    soundEnabled?: boolean
): Promise<void> {
    const notifApi = typeof Notification !== 'undefined' ? Notification : (typeof window !== 'undefined' ? (window as any).Notification : null);
    if (!notifApi || notifApi.permission !== 'granted') return;

    const shouldPlaySound = soundEnabled ?? isRestTimerSoundEnabled();
    const isSilent = !shouldPlaySound;

    const title = 'FitCoach Pro — Descanso Finalizado! 💪';
    const options: any = {
        body: `${label} concluído! Hora da próxima série.`,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'fitcoach-rest-timer',
        renotify: true,
        requireInteraction: false,
        silent: isSilent,
        data: { url: window.location.pathname }
    };

    // Pela especificação W3C Notifications, `vibrate` não pode coexistir com `silent: true`
    if (!isSilent) {
        options.vibrate = [300, 120, 300, 120, 450];
    }

    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.ready;
            await reg.showNotification(title, options);
            return;
        }
    } catch {}

    // Fallback apenas para navegadores desktop sem SW ativo
    try {
        new Notification(title, options);
    } catch {}
}

/**
 * Mantém a tela acesa durante o treino (Screen Wake Lock API),
 * mas respeita se o aluno apertar o botão físico de bloquear a tela
 * e reativa automaticamente quando ele desbloquear e voltar ao app.
 */
export async function acquireWorkoutWakeLock(): Promise<void> {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    if (document.visibilityState !== 'visible') return;

    try {
        if (!wakeLockSentinel || wakeLockSentinel.released) {
            wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
        }
    } catch {}
}

export async function releaseWorkoutWakeLock(): Promise<void> {
    try {
        if (wakeLockSentinel) {
            await wakeLockSentinel.release();
            wakeLockSentinel = null;
        }
    } catch {}
}
