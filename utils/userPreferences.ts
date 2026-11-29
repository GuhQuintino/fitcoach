export interface UserPreferences {
    focusMode: boolean;
    focusModeManual?: boolean;
    [key: string]: any;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
    focusMode: false
};

/**
 * Normalizes raw profile preferences JSON into a safe UserPreferences object,
 * ensuring focusMode defaults to false when missing or invalid while preserving all other keys.
 */
export const normalizeUserPreferences = (raw: unknown): UserPreferences => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ...DEFAULT_USER_PREFERENCES };
    }

    const record = raw as Record<string, any>;
    return {
        ...record,
        focusMode: Boolean(record.focusMode)
    };
};

/**
 * Builds the partial preferences payload when a user explicitly toggles Focus Mode,
 * marking focusModeManual so user intent can be distinguished from column defaults.
 */
export const buildFocusModeUpdate = (checked: boolean): Partial<UserPreferences> => ({
    focusMode: Boolean(checked),
    focusModeManual: true
});
