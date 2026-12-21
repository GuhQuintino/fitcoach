import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
    detectInAppBrowserName,
    detectNonSafariIOSBrowserName,
    detectPlatform,
    getPwaBrowserInfo,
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
    desktopWindows:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
};

describe('utils/pwaBrowser — iOS browser & in-app WebView detection', () => {
    it('detects iPhone Safari cleanly without triggering open-in-Safari warning', () => {
        const info = getPwaBrowserInfo(UA.iphoneSafari);
        expect(info.platform).toBe('ios');
        expect(info.isIOS).toBe(true);
        expect(info.isIOSSafari).toBe(true);
        expect(info.isInAppBrowser).toBe(false);
        expect(info.isNonSafariIOSBrowser).toBe(false);
        expect(info.iosBrowserKind).toBe('safari');
        expect(info.needsOpenInSafari).toBe(false);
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

    it('identifies Android and desktop browsers without requiring Safari', () => {
        expect(detectPlatform(UA.androidChrome)).toBe('android');
        const android = getPwaBrowserInfo(UA.androidChrome);
        expect(android.isAndroid).toBe(true);
        expect(android.isIOS).toBe(false);
        expect(android.iosBrowserKind).toBe('non-ios');
        expect(android.needsOpenInSafari).toBe(false);

        const desktop = getPwaBrowserInfo(UA.desktopWindows);
        expect(desktop.platform).toBe('other');
        expect(desktop.needsOpenInSafari).toBe(false);
    });
});

describe('iPhone PWA installation video integration regression', () => {
    const read = (relPath: string) =>
        fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

    it('ships lightweight mobile video at public/videos/tutorial-instalar-iphone.mp4 <= 2.5 MB', () => {
        const videoPath = path.resolve(
            process.cwd(),
            'public/videos/tutorial-instalar-iphone.mp4'
        );
        expect(fs.existsSync(videoPath)).toBe(true);
        const stat = fs.statSync(videoPath);
        expect(stat.size).toBeGreaterThan(100_000);
        expect(stat.size).toBeLessThanOrEqual(2.5 * 1024 * 1024);
    });

    it('wires InstallVideoModal with playsInline, metadata preload, chapter jump 14.0s, and copy fallback', () => {
        const modal = read('components/shared/InstallVideoModal.tsx');
        expect(modal).toContain('/videos/tutorial-instalar-iphone.mp4');
        expect(modal).toContain('IOS_INSTALL_SAFARI_CHAPTER_SECONDS = 14.0');
        expect(modal).toContain('playsInline');
        expect(modal).toContain('preload="metadata"');
        expect(modal).toContain('copyTextWithFallback');
        expect(modal).toContain('Do início: WhatsApp → Safari (0:00)');
        expect(modal).toContain('Já estou no Safari');
    });

    it('updates InstallTutorial iOS copy for iOS 26/27 & iOS 18 and exposes video trigger in Tutorial, Prompt, Login & Profile', () => {
        const tutorial = read('components/shared/InstallTutorial.tsx');
        const prompt = read('components/shared/PWAInstallPrompt.tsx');
        const login = read('pages/Login.tsx');
        const profile = read('pages/student/Profile.tsx');

        expect(tutorial).toContain('•••');
        expect(tutorial).toContain('Compartilhar');
        expect(tutorial).toContain('Adicionar à Tela de Início');
        expect(tutorial).toContain('Abrir como App da Web');
        expect(tutorial).toContain('Assistir vídeo passo a passo (40s)');
        expect(tutorial).toContain('InstallVideoModal');

        expect(prompt).toContain('InstallVideoModal');
        expect(prompt).toContain('Ver vídeo');

        expect(login).toContain('InstallVideoModal');
        expect(profile).toContain('<InstallTutorial />');
    });
});
