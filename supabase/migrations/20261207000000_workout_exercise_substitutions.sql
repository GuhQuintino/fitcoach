-- Migração: Registro de substituições de exercícios realizadas pelo aluno durante o treino
-- Permite que o coach visualize nos Feedbacks qual exercício foi substituído, o substituto,
-- as séries/cargas realizadas (via set_logs) e o motivo opcional informado pelo aluno.

CREATE TABLE IF NOT EXISTS public.workout_exercise_substitutions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workout_log_id UUID NOT NULL REFERENCES public.workout_logs(id) ON DELETE CASCADE,
    workout_item_id UUID NULL REFERENCES public.workout_items(id) ON DELETE SET NULL,
    original_exercise_id UUID NOT NULL,
    substitute_exercise_id UUID NOT NULL,
    reason TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT workout_exercise_substitutions_original_exercise_id_fkey
        FOREIGN KEY (original_exercise_id) REFERENCES public.exercises(id) ON DELETE RESTRICT,
    CONSTRAINT workout_exercise_substitutions_substitute_exercise_id_fkey
        FOREIGN KEY (substitute_exercise_id) REFERENCES public.exercises(id) ON DELETE RESTRICT,
    CONSTRAINT uq_workout_exercise_substitution_per_log
        UNIQUE (workout_log_id, original_exercise_id, substitute_exercise_id)
);

CREATE INDEX IF NOT EXISTS idx_workout_exercise_substitutions_log
    ON public.workout_exercise_substitutions(workout_log_id);

ALTER TABLE public.workout_exercise_substitutions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Student manage workout exercise substitutions" ON public.workout_exercise_substitutions;
CREATE POLICY "Student manage workout exercise substitutions"
ON public.workout_exercise_substitutions
FOR ALL
TO authenticated
USING (
    workout_log_id IN (
        SELECT id FROM public.workout_logs WHERE student_id = auth.uid()
    )
)
WITH CHECK (
    workout_log_id IN (
        SELECT id FROM public.workout_logs WHERE student_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "Coach see workout exercise substitutions" ON public.workout_exercise_substitutions;
CREATE POLICY "Coach see workout exercise substitutions"
ON public.workout_exercise_substitutions
FOR SELECT
TO authenticated
USING (
    workout_log_id IN (
        SELECT wl.id
        FROM public.workout_logs wl
        JOIN public.students_data sd ON wl.student_id = sd.id
        WHERE sd.coach_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "Admin manage workout exercise substitutions" ON public.workout_exercise_substitutions;
CREATE POLICY "Admin manage workout exercise substitutions"
ON public.workout_exercise_substitutions
FOR ALL
TO authenticated
USING (is_admin())
WITH CHECK (is_admin());
