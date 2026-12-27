import { supabase } from '../lib/supabaseClient';
import { saveOfflineWorkout, sanitizeSetLogPayload, OfflineWorkoutPayload } from './offlineSyncService';
import { sanitizeSetType } from './specialSetTokens';
import { removeActiveWorkout } from './activeWorkoutStorage';
import { extractExerciseSubstitutions } from './exerciseSubstitution';

// ─── Constantes configuráveis ───────────────────────────────────────
export const AUTO_FINALIZE_THRESHOLD = 0.6;   // 60% das séries completadas
export const STALE_TIMEOUT_HOURS = 4;          // Horas sem interação para considerar abandonado
export const MIN_SETS_ABSOLUTE = 3;            // Mínimo absoluto de séries completadas

// ─── Tipos ──────────────────────────────────────────────────────────
interface SavedSet {
    type: string;
    weight: string;
    reps: string;
    rpe: string;
    completed: boolean;
    completed_at?: string;
    time_completed?: string;
    distance_completed?: string;
    speed_actual?: string;
    hiit_cycles_completed?: string;
    set_method?: string | null;
    execution_mode?: string | null;
    tempo?: string | null;
    timer_mode?: string | null;
    drops?: Array<{
        weight: string;
        reps: string;
        completed: boolean;
    }>;
    sub_sets_records?: Array<{
        index: number;
        reps: string;
        completed: boolean;
    }>;
}

interface SavedExercise {
    id: string;           // exercise_id
    workout_item_id: string;
    name: string;
    feedback?: string;
    group_id?: string | null;
    substituted_from?: {
        id: string;
        name: string;
    };
    substitution_reason?: string | null;
    sets: SavedSet[];
}

export interface SavedWorkout {
    workoutId: string;
    exercises: SavedExercise[];
    exerciseGroups?: any[];
    startTime: string;
    workoutSeconds: number;
    isWorkoutPaused: boolean;
    lastUpdate: string;
}

export interface AutoFinalizeResult {
    success: boolean;
    workoutName?: string;
    completedSets: number;
    totalSets: number;
    savedOffline?: boolean;
    error?: string;
}

// ─── Funções utilitárias ────────────────────────────────────────────

/** Calcula estatísticas de completude do treino salvo */
export function getCompletionStats(saved: SavedWorkout) {
    let totalSets = 0;
    let completedSets = 0;

    saved.exercises.forEach(ex => {
        ex.sets.forEach(set => {
            totalSets++;
            if (set.completed) completedSets++;
        });
    });

    const completionPercentage = totalSets > 0 ? completedSets / totalSets : 0;

    return { totalSets, completedSets, completionPercentage };
}

/** Verifica se o treino está "stale" (abandonado) e elegível para auto-finalização */
export function isWorkoutStale(saved: SavedWorkout): boolean {
    // 1. Checar timeout
    const lastUpdate = new Date(saved.lastUpdate).getTime();
    if (isNaN(lastUpdate)) return false;

    const hoursSinceUpdate = (Date.now() - lastUpdate) / (1000 * 60 * 60);
    if (hoursSinceUpdate < STALE_TIMEOUT_HOURS) return false;

    // 2. Checar threshold de séries
    const { completedSets, completionPercentage } = getCompletionStats(saved);

    if (completedSets < MIN_SETS_ABSOLUTE) return false;
    if (completionPercentage < AUTO_FINALIZE_THRESHOLD) return false;

    return true;
}

/** Auto-finaliza o treino abandonado salvando no Supabase */
export async function autoFinalizeWorkout(
    saved: SavedWorkout,
    userId: string
): Promise<AutoFinalizeResult> {
    const { completedSets, totalSets } = getCompletionStats(saved);
    let createdLogId: string | null = null;

    try {
        // Calcular started_at/finished_at a partir dos timestamps completed_at
        const completedTimestamps: number[] = [];
        saved.exercises.forEach(ex => {
            ex.sets.forEach(set => {
                if (set.completed && set.completed_at) {
                    const ts = new Date(set.completed_at).getTime();
                    if (!isNaN(ts)) completedTimestamps.push(ts);
                }
            });
        });

        let realStartedAt: Date;
        let realFinishedAt: Date;

        if (completedTimestamps.length > 0) {
            const minTs = Math.min(...completedTimestamps);
            const maxTs = Math.max(...completedTimestamps);

            if (maxTs - minTs < 10000) {
                realStartedAt = new Date(maxTs - 60000);
                realFinishedAt = new Date(maxTs);
            } else {
                realStartedAt = new Date(minTs);
                realFinishedAt = new Date(maxTs);
            }
        } else {
            // Fallback: usar startTime e lastUpdate
            realStartedAt = new Date(saved.startTime);
            realFinishedAt = new Date(saved.lastUpdate);
        }

        // 1. Inserir workout_log (effort_rating null = auto-finalizado)
        const { data: logData, error: logError } = await (supabase
            .from('workout_logs') as any)
            .insert({
                student_id: userId,
                workout_id: saved.workoutId,
                started_at: realStartedAt.toISOString(),
                finished_at: realFinishedAt.toISOString(),
                effort_rating: null,
                feedback_notes: '⚡ Treino salvo automaticamente'
            })
            .select()
            .single();

        if (logError || !logData) throw logError || new Error('Falha ao obter ID do log');
        createdLogId = logData.id;

        // 2. Inserir set_logs para séries completadas
        const setsToInsert: any[] = [];
        saved.exercises.forEach(ex => {
            ex.sets.forEach((set: any, i) => {
                if (set.completed) {
                    const setCompletedAt = set.completed_at || realFinishedAt.toISOString();
                    setsToInsert.push({
                        workout_log_id: logData.id,
                        exercise_id: ex.id,
                        set_type: sanitizeSetType(set.type),
                        set_order: i,
                        weight_kg: parseFloat(set.weight) || 0,
                        reps_completed: parseInt(set.reps) || 0,
                        rpe_actual: parseInt(set.rpe) || null,
                        completed_at: setCompletedAt,
                        time_completed: parseInt(set.time_completed || '') || null,
                        distance_completed: parseFloat(set.distance_completed || '') || null,
                        speed_actual: parseFloat(set.speed_actual || '') || null,
                        hiit_cycles_completed: parseInt(set.hiit_cycles_completed || '') || null,
                        group_round: ex.group_id ? (i + 1) : null,
                        set_method: set.set_method || 'standard',
                        micro_set_index: null,
                        execution_mode: set.execution_mode || 'standard',
                        tempo_used: set.tempo || null,
                        timer_mode: set.timer_mode || 'standard'
                    });

                    if (set.drops && Array.isArray(set.drops)) {
                        set.drops.forEach((d: any, dIdx: number) => {
                            if (d.completed) {
                                setsToInsert.push({
                                    workout_log_id: logData.id,
                                    exercise_id: ex.id,
                                    set_type: 'drop',
                                    set_order: i,
                                    weight_kg: parseFloat(d.weight) || 0,
                                    reps_completed: parseInt(d.reps) || 0,
                                    rpe_actual: null,
                                    completed_at: setCompletedAt,
                                    time_completed: null,
                                    distance_completed: null,
                                    speed_actual: null,
                                    hiit_cycles_completed: null,
                                    group_round: ex.group_id ? (i + 1) : null,
                                    set_method: 'dropset',
                                    micro_set_index: dIdx + 1,
                                    execution_mode: set.execution_mode || 'standard',
                                    tempo_used: set.tempo || null,
                                    timer_mode: set.timer_mode || 'standard'
                                });
                            }
                        });
                    }

                    if (set.sub_sets_records && Array.isArray(set.sub_sets_records)) {
                        set.sub_sets_records.forEach((sub: any) => {
                            if (sub.completed || set.completed) {
                                setsToInsert.push({
                                    workout_log_id: logData.id,
                                    exercise_id: ex.id,
                                    set_type: sanitizeSetType(set.type),
                                    set_order: i,
                                    weight_kg: parseFloat(set.weight) || 0,
                                    reps_completed: parseInt(sub.reps) || 0,
                                    rpe_actual: null,
                                    completed_at: setCompletedAt,
                                    time_completed: null,
                                    distance_completed: null,
                                    speed_actual: null,
                                    hiit_cycles_completed: null,
                                    group_round: ex.group_id ? (i + 1) : null,
                                    set_method: set.set_method || 'standard',
                                    micro_set_index: sub.index,
                                    execution_mode: set.execution_mode || 'standard',
                                    tempo_used: set.tempo || null,
                                    timer_mode: set.timer_mode || 'standard'
                                });
                            }
                        });
                    }
                }
            });
        });

        if (setsToInsert.length > 0) {
            const sanitizedSetsToInsert = setsToInsert.map(s => ({
                workout_log_id: logData.id,
                ...sanitizeSetLogPayload(s, realFinishedAt.toISOString())
            }));
            const { error: setsError } = await (supabase
                .from('set_logs') as any)
                .insert(sanitizedSetsToInsert);
            if (setsError) throw setsError;
        }

        // 3. Inserir feedbacks de exercícios (se houver)
        const feedbacksToInsert = saved.exercises
            .filter(ex => ex.feedback && ex.feedback.trim() !== '')
            .map(ex => ({
                workout_log_id: logData.id,
                exercise_id: ex.id,
                feedback_text: ex.feedback!.trim()
            }));

        if (feedbacksToInsert.length > 0) {
            const { error: feedbackError } = await (supabase
                .from('exercise_feedback_logs') as any)
                .insert(feedbacksToInsert);
            if (feedbackError) throw feedbackError;
        }

        // 3b. Inserir substituições de exercícios (se houver)
        const substitutionsToInsert = extractExerciseSubstitutions(saved.exercises).map(sub => ({
            workout_log_id: logData.id,
            workout_item_id: sub.workout_item_id ?? null,
            original_exercise_id: sub.original_exercise_id,
            substitute_exercise_id: sub.substitute_exercise_id,
            reason: sub.reason ?? null
        }));

        if (substitutionsToInsert.length > 0) {
            const { error: subError } = await (supabase
                .from('workout_exercise_substitutions') as any)
                .insert(substitutionsToInsert);
            if (subError) throw subError;
        }

        // 4. Limpar armazenamento do treino ativo
        removeActiveWorkout(userId);

        return { success: true, completedSets, totalSets };
    } catch (error: any) {
        console.error('[AutoFinalize] Falha ao enviar para Supabase. Tentando salvar na fila offline:', error);

        // Rollback: se inseriu workout_log mas falhou nas séries, deletar do Supabase para evitar órfão
        if (createdLogId) {
            try {
                await (supabase.from('workout_logs') as any).delete().eq('id', createdLogId);
                console.log(`[AutoFinalize] Rollback efetuado para workout_log órfão ${createdLogId}`);
            } catch (cleanupErr) {
                console.error('[AutoFinalize] Falha no rollback do workout_log órfão:', cleanupErr);
            }
        }

        // Fallback: Se for erro de rede ou dispositivo offline, salva na fila local
        try {
            const completedTimestamps: number[] = [];
            saved.exercises.forEach(ex => {
                ex.sets.forEach(set => {
                    if (set.completed && set.completed_at) {
                        const ts = new Date(set.completed_at).getTime();
                        if (!isNaN(ts)) completedTimestamps.push(ts);
                    }
                });
            });

            let realStartedAt = new Date(saved.startTime);
            let realFinishedAt = new Date(saved.lastUpdate);

            if (completedTimestamps.length > 0) {
                const minTs = Math.min(...completedTimestamps);
                const maxTs = Math.max(...completedTimestamps);
                if (maxTs - minTs < 10000) {
                    realStartedAt = new Date(maxTs - 60000);
                    realFinishedAt = new Date(maxTs);
                } else {
                    realStartedAt = new Date(minTs);
                    realFinishedAt = new Date(maxTs);
                }
            }

            const setsToQueue: any[] = [];
            saved.exercises.forEach(ex => {
                ex.sets.forEach((set, i) => {
                    if (set.completed) {
                        const setCompletedAt = set.completed_at || realFinishedAt.toISOString();
                        setsToQueue.push({
                            exercise_id: ex.id,
                            set_type: sanitizeSetType(set.type),
                            set_order: i,
                            weight_kg: parseFloat(set.weight) || 0,
                            reps_completed: parseInt(set.reps) || 0,
                            rpe_actual: parseInt(set.rpe) || null,
                            completed_at: setCompletedAt,
                            time_completed: parseInt(set.time_completed || '') || null,
                            distance_completed: parseFloat(set.distance_completed || '') || null,
                            speed_actual: parseFloat(set.speed_actual || '') || null,
                            hiit_cycles_completed: parseInt(set.hiit_cycles_completed || '') || null,
                            group_round: ex.group_id ? (i + 1) : null,
                            set_method: set.set_method || 'standard',
                            micro_set_index: null,
                            execution_mode: set.execution_mode || 'standard',
                            tempo_used: set.tempo || null,
                            timer_mode: set.timer_mode || 'standard'
                        });

                        if (set.drops && Array.isArray(set.drops)) {
                            set.drops.forEach((d: any, dIdx: number) => {
                                if (d.completed || set.completed) {
                                    setsToQueue.push({
                                        exercise_id: ex.id,
                                        set_type: 'drop',
                                        set_order: i,
                                        weight_kg: parseFloat(d.weight) || 0,
                                        reps_completed: parseInt(d.reps) || 0,
                                        rpe_actual: null,
                                        completed_at: setCompletedAt,
                                        time_completed: null,
                                        distance_completed: null,
                                        speed_actual: null,
                                        hiit_cycles_completed: null,
                                        group_round: ex.group_id ? (i + 1) : null,
                                        set_method: 'dropset',
                                        micro_set_index: dIdx + 1,
                                        execution_mode: set.execution_mode || 'standard',
                                        tempo_used: set.tempo || null,
                                        timer_mode: set.timer_mode || 'standard'
                                    });
                                }
                            });
                        }

                        if (set.sub_sets_records && Array.isArray(set.sub_sets_records)) {
                            set.sub_sets_records.forEach((sub: any) => {
                                if (sub.completed || set.completed) {
                                    setsToQueue.push({
                                        exercise_id: ex.id,
                                        set_type: sanitizeSetType(set.type),
                                        set_order: i,
                                        weight_kg: parseFloat(set.weight) || 0,
                                        reps_completed: parseInt(sub.reps) || 0,
                                        rpe_actual: null,
                                        completed_at: setCompletedAt,
                                        time_completed: null,
                                        distance_completed: null,
                                        speed_actual: null,
                                        hiit_cycles_completed: null,
                                        group_round: ex.group_id ? (i + 1) : null,
                                        set_method: set.set_method || 'standard',
                                        micro_set_index: sub.index,
                                        execution_mode: set.execution_mode || 'standard',
                                        tempo_used: set.tempo || null,
                                        timer_mode: set.timer_mode || 'standard'
                                    });
                                }
                            });
                        }
                    }
                });
            });

            const feedbacksToQueue = saved.exercises
                .filter(ex => ex.feedback && ex.feedback.trim() !== '')
                .map(ex => ({
                    exercise_id: ex.id,
                    feedback_text: ex.feedback!.trim()
                }));

            const substitutionsToQueue = extractExerciseSubstitutions(saved.exercises);

            const offlinePayload: OfflineWorkoutPayload = {
                workoutLog: {
                    student_id: userId,
                    workout_id: saved.workoutId,
                    started_at: realStartedAt.toISOString(),
                    finished_at: realFinishedAt.toISOString(),
                    effort_rating: null,
                    feedback_notes: '⚡ Treino salvo automaticamente (Offline)'
                },
                setLogs: setsToQueue.map(s => sanitizeSetLogPayload(s, realFinishedAt.toISOString())),
                exerciseFeedbacks: feedbacksToQueue,
                exerciseSubstitutions: substitutionsToQueue
            };

            const offlineRes = saveOfflineWorkout(offlinePayload);
            if (offlineRes.success) {
                removeActiveWorkout(userId);
                return {
                    success: true,
                    completedSets,
                    totalSets,
                    savedOffline: true
                };
            }
        } catch (offlineErr) {
            console.error('[AutoFinalize] Falha crítica no fallback offline:', offlineErr);
        }

        return {
            success: false,
            completedSets,
            totalSets,
            error: error.message || 'Erro desconhecido'
        };
    }
}
