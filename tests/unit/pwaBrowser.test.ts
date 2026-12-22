import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
    detectInAppBrowserName,
    detectNonChromeAndroidBrowserName,
    detectNonSafariIOSBrowserName,
    detectPlatform,
    getPwaBrowserInfo,
    isAndroidChromeUserAgent,
    isIOSSafariUserAgent,
    isIOSUserAgent,
} from '../../utils/pwaBrowser';

const UA = {
    iphoneSafari:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1',
    ipadOSSafari:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
    macOSSafari:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Safari/605.1.15',
    iphoneStandalone:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    iphoneWhatsApp:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 WhatsApp/2.25.2',
    iphoneGenericWebView:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
    iphoneInstagram:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D60 Instagram 365.0.0.21.92 (iPhone16,2; iOS 18_3; pt_BR)',
    iphoneFacebook:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D60 [FBAN/FBIOS;FBAV/498.0.0.48.108]',
    iphoneTikTok:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D60 BytedanceWebview/d8a21c6 TikTok/38.1.0',
    iphoneLine:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22D60 Safari Line/14.12.0',
    iphoneChrome:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/133.0.6943.84 Mobile/15E148 Safari/604.1',
    iphoneFirefox:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/135.0 Mobile/15E148 Safari/605.1.15',
    iphoneEdge:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/133.0.3065.59 Mobile/15E148 Safari/605.1.15',
    iphoneOpera:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) OPiOS/16.0.14 Mobile/15E148 Safari/605.1.15',
    androidChrome:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.6943.89 Mobile Safari/537.36',
    androidWhatsApp:
        'Mozilla/5.0 (Linux; Android 15; SM-S938B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/133.0.6943.89 Mobile Safari/537.36 WhatsApp/2.25.2',
    androidGenericWebView:
        'Mozilla/5.0 (Linux; Android 15; SM-S938B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/133.0.6943.89 Mobile Safari/537.36',
    androidInstagram:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/133.0.6943.89 Mobile Safari/537.36 Instagram 365.0.0.21.92 Android',
    androidSamsungInternet:
        'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
    androidFirefox:
        'Mozilla/5.0 (Android 15; Mobile; rv:135.0) Gecko/135.0 Firefox/135.0',
    androidEdge:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.6943.89 Mobile Safari/537.36 EdgA/133.0.3065.59',
    androidOpera:
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.6943.89 Mobile Safari/537.36 OPR/86.2.4542.82865',
    desktopWindows:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
};

describe('utils/pwaBrowser — iOS & Android browser / in-app WebView detection', () => {
    it('detects iPhone Safari cleanly without triggering open-in-Safari warning', () => {
        const info = getPwaBrowserInfo(UA.iphoneSafari);
        expect(info.platform).toBe('ios');
        expect(info.isIOS).toBe(true);
        expect(info.isIOSSafari).toBe(true);
        expect(info.isInAppBrowser).toBe(false);
        expect(info.isNonSafariIOSBrowser).toBe(false);
        expect(info.iosBrowserKind).toBe('safari');
        expect(info.needsOpenInSafari).toBe(false);
        expect(info.needsOpenInChrome).toBe(false);
        expect(isIOSSafariUserAgent(UA.iphoneSafari)).toBe(true);
    });

    it('detects iPadOS desktop-class Safari via maxTouchPoints while keeping macOS as desktop', () => {
        expect(isIOSUserAgent(UA.ipadOSSafari, 5)).toBe(true);
        expect(isIOSUserAgent(UA.macOSSafari, 0)).toBe(false);

        const ipad = getPwaBrowserInfo(UA.ipadOSSafari, { maxTouchPoints: 5 });
        expect(ipad.isIOS).toBe(true);
        expect(ipad.isIOSSafari).toBe(true);
        expect(ipad.needsOpenInSafari).toBe(false);

        const mac = getPwaBrowserInfo(UA.macOSSafari, { maxTouchPoints: 0 });
        expect(mac.platform).toBe('other');
        expect(mac.isIOS).toBe(false);
        expect(mac.needsOpenInSafari).toBe(false);
        expect(mac.needsOpenInChrome).toBe(false);
    });

    it('treats iOS standalone PWA as installed (never flagged as in-app WebView)', () => {
        const info = getPwaBrowserInfo(UA.iphoneStandalone, { isStandalone: true });
        expect(info.isIOS).toBe(true);
        expect(info.isStandalone).toBe(true);
        expect(info.isInAppBrowser).toBe(false);
        expect(info.isIOSSafari).toBe(true);
        expect(info.needsOpenInSafari).toBe(false);
    });

    it('detects iOS in-app browsers (WhatsApp, Instagram, Facebook, TikTok, Line, generic WKWebView)', () => {
        const cases: Array<[string, string]> = [
            [UA.iphoneWhatsApp, 'WhatsApp'],
            [UA.iphoneInstagram, 'Instagram'],
            [UA.iphoneFacebook, 'Facebook'],
            [UA.iphoneTikTok, 'TikTok'],
            [UA.iphoneLine, 'Line'],
        ];

        for (const [ua, expectedName] of cases) {
            expect(detectInAppBrowserName(ua)).toBe(expectedName);
            const info = getPwaBrowserInfo(ua);
            expect(info.isIOS).toBe(true);
            expect(info.isInAppBrowser).toBe(true);
            expect(info.inAppBrowserName).toBe(expectedName);
            expect(info.isIOSSafari).toBe(false);
            expect(info.iosBrowserKind).toBe('in-app');
            expect(info.needsOpenInSafari).toBe(true);
        }

        const genericWebView = getPwaBrowserInfo(UA.iphoneGenericWebView, { isStandalone: false });
        expect(genericWebView.isInAppBrowser).toBe(true);
        expect(genericWebView.iosBrowserKind).toBe('in-app');
        expect(genericWebView.needsOpenInSafari).toBe(true);
    });

    it('detects non-Safari iOS browsers (Chrome, Firefox, Edge, Opera) and prompts Safari', () => {
        const cases: Array<[string, string]> = [
            [UA.iphoneChrome, 'Chrome'],
            [UA.iphoneFirefox, 'Firefox'],
            [UA.iphoneEdge, 'Edge'],
            [UA.iphoneOpera, 'Opera'],
        ];

        for (const [ua, expectedName] of cases) {
            expect(detectNonSafariIOSBrowserName(ua)).toBe(expectedName);
            const info = getPwaBrowserInfo(ua);
            expect(info.isIOS).toBe(true);
            expect(info.isNonSafariIOSBrowser).toBe(true);
            expect(info.nonSafariIOSBrowserName).toBe(expectedName);
            expect(info.isIOSSafari).toBe(false);
            expect(info.iosBrowserKind).toBe('other-browser');
            expect(info.needsOpenInSafari).toBe(true);
        }
    });

    it('detects Android Chrome cleanly vs Android in-app WebViews and non-Chrome browsers', () => {
        expect(detectPlatform(UA.androidChrome)).toBe('android');
        expect(isAndroidChromeUserAgent(UA.androidChrome)).toBe(true);

        const chrome = getPwaBrowserInfo(UA.androidChrome);
        expect(chrome.isAndroid).toBe(true);
        expect(chrome.isAndroidChrome).toBe(true);
        expect(chrome.isInAppBrowser).toBe(false);
        expect(chrome.needsOpenInChrome).toBe(false);
        expect(chrome.needsOpenInSafari).toBe(false);

        const whatsapp = getPwaBrowserInfo(UA.androidWhatsApp);
        expect(whatsapp.isAndroid).toBe(true);
        expect(whatsapp.isInAppBrowser).toBe(true);
        expect(whatsapp.inAppBrowserName).toBe('WhatsApp');
        expect(whatsapp.isAndroidChrome).toBe(false);
        expect(whatsapp.needsOpenInChrome).toBe(true);

        const instagram = getPwaBrowserInfo(UA.androidInstagram);
        expect(instagram.inAppBrowserName).toBe('Instagram');
        expect(instagram.needsOpenInChrome).toBe(true);

        const genericAndroidWv = getPwaBrowserInfo(UA.androidGenericWebView);
        expect(genericAndroidWv.isInAppBrowser).toBe(true);
        expect(genericAndroidWv.isAndroidChrome).toBe(false);
        expect(genericAndroidWv.needsOpenInChrome).toBe(true);

        const standaloneAndroid = getPwaBrowserInfo(UA.androidGenericWebView, {
            isStandalone: true,
        });
        expect(standaloneAndroid.isStandalone).toBe(true);
        expect(standaloneAndroid.isInAppBrowser).toBe(false);
        expect(standaloneAndroid.needsOpenInChrome).toBe(false);

        const nonChromeCases: Array<[string, string]> = [
            [UA.androidSamsungInternet, 'Samsung Internet'],
            [UA.androidFirefox, 'Firefox'],
            [UA.androidEdge, 'Edge'],
            [UA.androidOpera, 'Opera'],
        ];
        for (const [ua, expectedName] of nonChromeCases) {
            expect(detectNonChromeAndroidBrowserName(ua)).toBe(expectedName);
            const info = getPwaBrowserInfo(ua);
            expect(info.isAndroid).toBe(true);
            expect(info.isNonChromeAndroidBrowser).toBe(true);
            expect(info.nonChromeAndroidBrowserName).toBe(expectedName);
            expect(info.isAndroidChrome).toBe(false);
            expect(info.needsOpenInChrome).toBe(true);
        }

        const desktop = getPwaBrowserInfo(UA.desktopWindows);
        expect(desktop.platform).toBe('other');
        expect(desktop.needsOpenInSafari).toBe(false);
        expect(desktop.needsOpenInChrome).toBe(false);
    });
});

describe('iPhone & Android PWA installation video integration regression', () => {
    const read = (relPath: string) =>
        fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

    it('ships lightweight mobile videos at public/videos/tutorial-instalar-{iphone,android}.mp4 <= 2.5 MB', () => {
        for (const filename of [
            'tutorial-instalar-iphone.mp4',
            'tutorial-instalar-android.mp4',
        ]) {
            const videoPath = path.resolve(process.cwd(), 'public/videos', filename);
            expect(fs.existsSync(videoPath)).toBe(true);
            const stat = fs.statSync(videoPath);
            expect(stat.size).toBeGreaterThan(100_000);
            expect(stat.size).toBeLessThanOrEqual(2.5 * 1024 * 1024);
        }
    });

    it('wires InstallVideoModal for both iPhone & Android with playsInline, metadata preload, chapter jump 14.0s, and copy fallback', () => {
        const modal = read('components/shared/InstallVideoModal.tsx');
        expect(modal).toContain('/videos/tutorial-instalar-iphone.mp4');
        expect(modal).toContain('/videos/tutorial-instalar-android.mp4');
        expect(modal).toContain('IOS_INSTALL_SAFARI_CHAPTER_SECONDS = 14.0');
        expect(modal).toContain('ANDROID_INSTALL_CHROME_CHAPTER_SECONDS = 14.0');
        expect(modal).toContain('playsInline');
        expect(modal).toContain('preload="metadata"');
        expect(modal).toContain('copyTextWithFallback');
        expect(modal).toContain('Do início: WhatsApp →');
        expect(modal).toContain('Já estou no');
    });

    it('wires iPhone & Android install copy and video triggers in InstallTutorial, PWAInstallPrompt, Login & Profile', () => {
        const tutorial = read('components/shared/InstallTutorial.tsx');
        const prompt = read('components/shared/PWAInstallPrompt.tsx');
        const login = read('pages/Login.tsx');
        const profile = read('pages/student/Profile.tsx');

        expect(tutorial).toContain('•••');
        expect(tutorial).toContain('Compartilhar');
        expect(tutorial).toContain('Adicionar à Tela de Início');
        expect(tutorial).toContain('Abrir como App da Web');
        expect(tutorial).toContain('Instalar app');
        expect(tutorial).toContain('Assistir vídeo passo a passo (40s)');
        expect(tutorial).toContain('InstallVideoModal');
        expect(tutorial).toContain('platform={selectedPlatform}');

        expect(prompt).toContain('InstallVideoModal');
        expect(prompt).toContain('Ver vídeo');
        expect(prompt).toContain('needsOpenInChrome');

        expect(login).toContain('InstallVideoModal');
        expect(login).toContain('needsOpenInChrome');
        expect(profile).toContain('<InstallTutorial />');
    });
});
