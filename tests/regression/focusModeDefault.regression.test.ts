import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    DEFAULT_USER_PREFERENCES,
    normalizeUserPreferences,
    buildFocusModeUpdate
} from '../../utils/userPreferences';

const ROOT_DIR = path.resolve(__dirname, '../..');

describe('REGRESSION TEST: Focus Mode default off & manual preference tracking', () => {
    it('defaults focusMode to false in DEFAULT_USER_PREFERENCES', () => {
        expect(DEFAULT_USER_PREFERENCES.focusMode).toBe(false);
    });

    it('normalizes missing or non-object preferences to focusMode: false without dropping existing keys', () => {
        expect(normalizeUserPreferences(null)).toEqual({ focusMode: false });
        expect(normalizeUserPreferences(undefined)).toEqual({ focusMode: false });
        expect(normalizeUserPreferences([])).toEqual({ focusMode: false });
        expect(normalizeUserPreferences('invalid')).toEqual({ focusMode: false });
        expect(normalizeUserPreferences({})).toEqual({ focusMode: false });

        expect(
            normalizeUserPreferences({
                activity_level: 'moderate',
                notifications: { push: true }
            })
        ).toEqual({
            activity_level: 'moderate',
            notifications: { push: true },
            focusMode: false
        });
    });

    it('preserves explicit focusMode and focusModeManual flags when already set', () => {
        expect(
            normalizeUserPreferences({
                focusMode: true,
                focusModeManual: true,
                activity_level: 'active'
            })
        ).toEqual({
            focusMode: true,
            focusModeManual: true,
            activity_level: 'active'
        });
    });

    it('buildFocusModeUpdate marks focusModeManual: true for explicit user toggles', () => {
        expect(buildFocusModeUpdate(true)).toEqual({
            focusMode: true,
            focusModeManual: true
        });
        expect(buildFocusModeUpdate(false)).toEqual({
            focusMode: false,
            focusModeManual: true
        });
    });

    it('migration explicitly alters column default to focusMode: false and scopes backfill to non-manual students', () => {
        const migrationPath = path.join(
            ROOT_DIR,
            'supabase/migrations/20261129000000_disable_focus_mode_default.sql'
        );
        const sql = fs.readFileSync(migrationPath, 'utf8');

        expect(sql).toMatch(/ALTER TABLE\s+public\.profiles[\s\S]*ALTER COLUMN\s+preferences\s+SET DEFAULT/i);
        expect(sql).toContain('"focusMode": false');
        expect(sql).toMatch(/jsonb_set\s*\(/i);
        expect(sql).toMatch(/WHERE\s+role\s*=\s*'student'/i);
        expect(sql).toContain('focusModeManual');
    });

    it('Profile.tsx uses buildFocusModeUpdate and AuthContext.tsx normalizes and syncs cache on updatePreferences', () => {
        const profileSource = fs.readFileSync(
            path.join(ROOT_DIR, 'pages/student/Profile.tsx'),
            'utf8'
        );
        const authContextSource = fs.readFileSync(
            path.join(ROOT_DIR, 'contexts/AuthContext.tsx'),
            'utf8'
        );

        expect(profileSource).toContain('buildFocusModeUpdate');
        expect(profileSource).toContain('updatePreferences(buildFocusModeUpdate(checked))');

        expect(authContextSource).toContain('normalizeUserPreferences');
        expect(authContextSource).toContain('DEFAULT_USER_PREFERENCES');
        expect(authContextSource).toContain('setCachedAuthProfile(user.id, { ...cached, preferences: updated })');
    });
});
