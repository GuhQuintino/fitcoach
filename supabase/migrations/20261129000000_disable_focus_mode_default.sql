-- =============================================================================
-- Migration: Disable Focus Mode by default and backfill student profiles
-- Date: 2026-11-29
-- =============================================================================

-- 1. Explicitly update the column default so new signups start with focusMode = false
ALTER TABLE public.profiles
    ALTER COLUMN preferences SET DEFAULT '{
        "focusMode": false,
        "notifications": {
            "push": true,
            "email": false,
            "reminders": true,
            "evolution_photos": true,
            "plan_expiration": true,
            "quiet_hours_start": "21:30",
            "quiet_hours_end": "07:30",
            "preferred_training_time": null
        }
    }'::jsonb;

-- 2. Backfill existing student profiles that inherited focusMode = true from the old default,
--    preserving all other preference keys and respecting any future manual opt-ins.
UPDATE public.profiles
SET preferences = jsonb_set(
    COALESCE(preferences, '{}'::jsonb),
    '{focusMode}',
    'false'::jsonb,
    true
)
WHERE role = 'student'
  AND COALESCE((preferences->>'focusMode')::boolean, false) = true
  AND COALESCE((preferences->>'focusModeManual')::boolean, false) = false;
