import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

const read = (relPath: string) =>
    fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('iOS PWA top safe-area and sticky header regression', () => {
    it('defines pt-safe-2, pt-safe-3, pt-safe-4 and uses overflow-x: clip on html/body in index.css', () => {
        const css = read('index.css');
        expect(css).toContain('.pt-safe-2');
        expect(css).toContain('calc(0.5rem + env(safe-area-inset-top, 0px))');
        expect(css).toContain('.pt-safe-3');
        expect(css).toContain('calc(0.75rem + env(safe-area-inset-top, 0px))');
        expect(css).toContain('.pt-safe-4');
        expect(css).toContain('calc(1rem + env(safe-area-inset-top, 0px))');

        const htmlBlock = css.match(/html\s*\{[^}]*\}/)?.[0] ?? '';
        const bodyBlock = css.match(/(?<!\.dark\s)body\s*\{[^}]*\}/)?.[0] ?? '';
        expect(htmlBlock).toContain('overflow-x: clip;');
        expect(htmlBlock).not.toContain('overflow-x: hidden;');
        expect(bodyBlock).toContain('overflow-x: clip;');
        expect(bodyBlock).not.toContain('overflow-x: hidden;');
    });

    it('uses overflow-x-clip instead of overflow-x-hidden in MainLayout.tsx', () => {
        const layout = read('components/Layout/MainLayout.tsx');
        expect(layout).toContain('overflow-x-clip');
        expect(layout).not.toContain('overflow-x-hidden');
    });

    it('pads WorkoutExecution sticky header with pt-safe-3 and renders bottom Concluir Treino button', () => {
        const exec = read('pages/student/WorkoutExecution.tsx');
        expect(exec).toMatch(/<header className="sticky top-0[^"]*pt-safe-3[^"]*pb-3/);
        expect(exec).toContain('aria-label="Concluir treino ao final da lista"');
        expect(exec).toContain('Concluir Treino');
    });

    it('pads sticky headers on Selection, History, and Evolution without conflicting relative sticky', () => {
        const selection = read('pages/student/Selection.tsx');
        const history = read('pages/student/History.tsx');
        const evolution = read('pages/student/Evolution.tsx');

        expect(selection).not.toContain('relative sticky');
        expect(history).not.toContain('relative sticky');
        expect(evolution).not.toContain('relative sticky');

        const selectionHeaders = selection.match(/<header className="[^"]*"/g) ?? [];
        expect(selectionHeaders.length).toBeGreaterThanOrEqual(2);
        for (const h of selectionHeaders) {
            expect(h).toContain('pt-safe-3');
        }

        expect(history).toMatch(/<header className="sticky top-0[^"]*pt-safe-4/);
        expect(evolution).toMatch(/<header className="[^"]*pt-safe-4[^"]*sticky top-0/);
    });

    it('pads Dashboard and Profile headers for Dynamic Island / notch clearance', () => {
        const dashboard = read('pages/student/Dashboard.tsx');
        const profile = read('pages/student/Profile.tsx');
        expect(dashboard).toContain('pt-[max(3rem,calc(1rem+env(safe-area-inset-top,0px)))]');
        expect(profile).toContain('pt-[max(3rem,calc(1rem+env(safe-area-inset-top,0px)))]');
    });

    it('pads OfflineBanner sticky states with pt-safe-2', () => {
        const banner = read('components/shared/OfflineBanner.tsx');
        const matches = banner.match(/pt-safe-2 pb-2/g) ?? [];
        expect(matches.length).toBe(3);
    });
});
