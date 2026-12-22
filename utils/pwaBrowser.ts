export type PwaPlatform = 'ios' | 'android' | 'other';
export type IosBrowserKind = 'safari' | 'in-app' | 'other-browser' | 'non-ios';

export interface PwaBrowserInfo {
    platform: PwaPlatform;
    isIOS: boolean;
    isAndroid: boolean;
    isStandalone: boolean;
    isInAppBrowser: boolean;
    inAppBrowserName: string | null;
    isNonSafariIOSBrowser: boolean;
    nonSafariIOSBrowserName: string | null;
    isIOSSafari: boolean;
    iosBrowserKind: IosBrowserKind;
    needsOpenInSafari: boolean;
    isNonChromeAndroidBrowser: boolean;
    nonChromeAndroidBrowserName: string | null;
    isAndroidChrome: boolean;
    needsOpenInChrome: boolean;
}

export interface BrowserDetectionOptions {
    maxTouchPoints?: number;
    isStandalone?: boolean;
}

const IN_APP_BROWSER_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
    { name: 'WhatsApp', pattern: /whatsapp/i },
    { name: 'Instagram', pattern: /instagram/i },
    { name: 'Facebook', pattern: /fban|fbav|fb_iab|fbios|messenger/i },
    { name: 'TikTok', pattern: /tiktok|bytedancewebview|musical_ly|trill/i },
    { name: 'Line', pattern: /\bline\//i },
    { name: 'LinkedIn', pattern: /linkedinapp/i },
    { name: 'X', pattern: /twitter/i },
];

const NON_SAFARI_IOS_BROWSER_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
    { name: 'Chrome', pattern: /crios/i },
    { name: 'Firefox', pattern: /fxios/i },
    { name: 'Edge', pattern: /edgios/i },
    { name: 'Opera', pattern: /opios|opt\//i },
    { name: 'DuckDuckGo', pattern: /duckduckgo/i },
    { name: 'Brave', pattern: /\bbrave\b/i },
    { name: 'Google', pattern: /\bgsa\//i },
];

const NON_CHROME_ANDROID_BROWSER_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
    { name: 'Samsung Internet', pattern: /samsungbrowser/i },
    { name: 'Edge', pattern: /edga\//i },
    { name: 'Opera', pattern: /\bopr\/|opera/i },
    { name: 'Firefox', pattern: /firefox\//i },
    { name: 'UC Browser', pattern: /ucbrowser/i },
    { name: 'Mi Browser', pattern: /miuibrowser|xiaomi/i },
    { name: 'DuckDuckGo', pattern: /duckduckgo/i },
    { name: 'Yandex', pattern: /yabrowser/i },
];

export function isIOSUserAgent(userAgent: string, maxTouchPoints = 0): boolean {
    if (!userAgent) return false;
    if (/iphone|ipad|ipod/i.test(userAgent)) return true;
    // iPadOS 13+ reports Macintosh UA with multi-touch support
    return /\bmacintosh\b/i.test(userAgent) && maxTouchPoints > 1;
}

export function detectPlatform(userAgent: string, maxTouchPoints = 0): PwaPlatform {
    if (isIOSUserAgent(userAgent, maxTouchPoints)) return 'ios';
    if (/android/i.test(userAgent)) return 'android';
    return 'other';
}

export function detectInAppBrowserName(userAgent: string): string | null {
    if (!userAgent) return null;
    for (const entry of IN_APP_BROWSER_PATTERNS) {
        if (entry.pattern.test(userAgent)) {
            return entry.name;
        }
    }
    return null;
}

export function detectNonSafariIOSBrowserName(userAgent: string): string | null {
    if (!userAgent) return null;
    for (const entry of NON_SAFARI_IOS_BROWSER_PATTERNS) {
        if (entry.pattern.test(userAgent)) {
            return entry.name;
        }
    }
    return null;
}

export function detectNonChromeAndroidBrowserName(userAgent: string): string | null {
    if (!userAgent) return null;
    for (const entry of NON_CHROME_ANDROID_BROWSER_PATTERNS) {
        if (entry.pattern.test(userAgent)) {
            return entry.name;
        }
    }
    return null;
}

export function isIOSSafariUserAgent(
    userAgent: string,
    options: BrowserDetectionOptions = {}
): boolean {
    const { maxTouchPoints = 0, isStandalone = false } = options;
    if (!isIOSUserAgent(userAgent, maxTouchPoints)) return false;
    if (detectInAppBrowserName(userAgent)) return false;
    if (detectNonSafariIOSBrowserName(userAgent)) return false;
    if (isStandalone) return true;
    return /safari/i.test(userAgent);
}

export function isAndroidChromeUserAgent(
    userAgent: string,
    options: Pick<BrowserDetectionOptions, 'isStandalone'> = {}
): boolean {
    const { isStandalone = false } = options;
    if (!/android/i.test(userAgent)) return false;
    if (detectInAppBrowserName(userAgent)) return false;
    if (detectNonChromeAndroidBrowserName(userAgent)) return false;
    if (!isStandalone && /\bwv\b/i.test(userAgent)) return false;
    if (isStandalone) return true;
    return /chrome\//i.test(userAgent);
}

export function getPwaBrowserInfo(
    userAgent: string,
    options: BrowserDetectionOptions = {}
): PwaBrowserInfo {
    const maxTouchPoints = options.maxTouchPoints ?? 0;
    const isStandalone = Boolean(options.isStandalone);
    const platform = detectPlatform(userAgent, maxTouchPoints);
    const isIOS = platform === 'ios';
    const isAndroid = platform === 'android';

    const explicitInAppName = detectInAppBrowserName(userAgent);
    const nonSafariIOSBrowserName = isIOS ? detectNonSafariIOSBrowserName(userAgent) : null;
    const isNonSafariIOSBrowser = Boolean(nonSafariIOSBrowserName);

    const nonChromeAndroidBrowserName = isAndroid
        ? detectNonChromeAndroidBrowserName(userAgent)
        : null;
    const isNonChromeAndroidBrowser = Boolean(nonChromeAndroidBrowserName);

    // On iOS, embedded WKWebView browsers (including some WhatsApp/in-app containers)
    // expose AppleWebKit without a Safari/ token while not in standalone mode.
    const isGenericIOSWebView =
        isIOS &&
        !isStandalone &&
        !explicitInAppName &&
        !isNonSafariIOSBrowser &&
        /applewebkit/i.test(userAgent) &&
        !/safari/i.test(userAgent);

    // On Android, embedded WebViews include the `; wv)` token in their UA string.
    const isGenericAndroidWebView =
        isAndroid &&
        !isStandalone &&
        !explicitInAppName &&
        !isNonChromeAndroidBrowser &&
        /\bwv\b/i.test(userAgent);

    const inAppBrowserName =
        explicitInAppName ??
        (isGenericIOSWebView || isGenericAndroidWebView ? 'navegador interno' : null);
    const isInAppBrowser = Boolean(inAppBrowserName);

    const isIOSSafari =
        isIOS &&
        !isInAppBrowser &&
        !isNonSafariIOSBrowser &&
        (isStandalone || /safari/i.test(userAgent));

    const isAndroidChrome =
        isAndroid &&
        !isInAppBrowser &&
        !isNonChromeAndroidBrowser &&
        (isStandalone || /chrome\//i.test(userAgent));

    let iosBrowserKind: IosBrowserKind = 'non-ios';
    if (isIOS) {
        if (isInAppBrowser) {
            iosBrowserKind = 'in-app';
        } else if (isNonSafariIOSBrowser) {
            iosBrowserKind = 'other-browser';
        } else if (isIOSSafari) {
            iosBrowserKind = 'safari';
        } else {
            iosBrowserKind = 'other-browser';
        }
    }

    const needsOpenInSafari = isIOS && !isStandalone && !isIOSSafari;
    const needsOpenInChrome = isAndroid && !isStandalone && !isAndroidChrome;

    return {
        platform,
        isIOS,
        isAndroid,
        isStandalone,
        isInAppBrowser,
        inAppBrowserName,
        isNonSafariIOSBrowser,
        nonSafariIOSBrowserName,
        isIOSSafari,
        iosBrowserKind,
        needsOpenInSafari,
        isNonChromeAndroidBrowser,
        nonChromeAndroidBrowserName,
        isAndroidChrome,
        needsOpenInChrome,
    };
}

export function detectStandaloneMode(): boolean {
    if (typeof window === 'undefined') return false;
    const nav = window.navigator as Navigator & { standalone?: boolean };
    const mediaStandalone =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches;
    const iosStandalone = Boolean(nav.standalone);
    const androidReferrer =
        typeof document !== 'undefined' && document.referrer.includes('android-app://');
    return mediaStandalone || iosStandalone || androidReferrer;
}

export function getCurrentPwaBrowserInfo(): PwaBrowserInfo {
    if (typeof window === 'undefined') {
        return getPwaBrowserInfo('', { maxTouchPoints: 0, isStandalone: false });
    }
    return getPwaBrowserInfo(window.navigator.userAgent || '', {
        maxTouchPoints: window.navigator.maxTouchPoints || 0,
        isStandalone: detectStandaloneMode(),
    });
}

export async function copyTextWithFallback(text: string): Promise<boolean> {
    if (typeof window === 'undefined' || !text) return false;

    if (window.navigator?.clipboard?.writeText) {
        try {
            await window.navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Fall through to execCommand fallback for restricted WebViews
        }
    }

    if (typeof document === 'undefined') return false;

    try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);

        textarea.focus();
        textarea.select();
        textarea.setSelectionRange(0, text.length);

        const copied = document.execCommand('copy');
        document.body.removeChild(textarea);
        return copied;
    } catch {
        return false;
    }
}
