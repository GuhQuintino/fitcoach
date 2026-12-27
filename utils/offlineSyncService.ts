import { supabase } from '../lib/supabaseClient';
import { sanitizeSetType } from './specialSetTokens';

export const MAX_OFFLINE_QUEUE_ITEMS = 10;
export const MAX_SYNC_RETRIES = 3;
export const OFFLINE_QUEUE_KEY = 'fc_offline_sync_queue';
export const OFFLINE_QUEUE_UPDATED_EVENT = 'fc_offline_queue_updated';

export interface OfflineSetLog {
    exercise_id: string;
    set_type: string;
    set_order: number;
    weight_kg: number;
    reps_completed: number;
    rpe_actual: number | null;
    completed_at?: string | null;
    time_completed?: number | null;
    distance_completed?: number | null;
    speed_actual?: number | null;
    hiit_cycles_completed?: number | null;
    group_round?: number | null;
    set_method?: string | null;
    micro_set_index?: number | null;
    execution_mode?: string | null;
    tempo_used?: string | null;
    timer_mode?: string | null;
}

export interface OfflineExerciseFeedback {
    exercise_id: string;
    feedback_text: string;
}

export interface OfflineExerciseSubstitution {
    workout_item_id?: string | null;
    original_exercise_id: string;
    substitute_exercise_id: string;
    reason?: string | null;
}

export interface OfflineWorkoutPayload {
    workoutLog: {
        student_id: string;
        workout_id: string | null;
        started_at: string;
        finished_at: string;
        effort_rating: number | null;
        feedback_notes?: string | null;
    };
    setLogs: OfflineSetLog[];
    exerciseFeedbacks: OfflineExerciseFeedback[];
    exerciseSubstitutions?: OfflineExerciseSubstitution[];
}

export interface OfflineQueueItem {
    id: string;
    type: 'workout_complete';
    payload: OfflineWorkoutPayload;
    createdAt: string;
    retryCount: number;
    lastError?: string;
}

/** Retorna todos os itens pendentes na fila de sincronização */
export function getOfflineQueue(): OfflineQueueItem[] {
    try {
        const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        console.error('[OfflineSync] Erro ao ler fila do localStorage:', e);
        return [];
    }
}

function emitOfflineQueueUpdated(): void {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
            window.dispatchEvent(new Event(OFFLINE_QUEUE_UPDATED_EVENT));
        } catch {
            // ignore in non-browser environments
        }
    }
}

/** Salva a fila atualizada no localStorage */
function persistOfflineQueue(queue: OfflineQueueItem[]): void {
    try {
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
        emitOfflineQueueUpdated();
    } catch (e) {
        console.error('[OfflineSync] Erro ao persistir fila:', e);
    }
}

/** Retorna a quantidade de treinos aguardando sincronização */
export function getPendingSyncCount(): number {
    return getOfflineQueue().length;
}

/** Retorna o primeiro erro de sincronização registrado na fila (se houver) */
export function getLastSyncError(): string | null {
    const queue = getOfflineQueue();
    for (const item of queue) {
        if (item.lastError && item.lastError.trim() !== '') {
            return item.lastError.trim();
        }
    }
    return null;
}

function sanitizeOptionalRangeInt(value: unknown, min: number, max: number): number | null {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return null;
    const rounded = Math.round(n);
    if (rounded < min || rounded > max) return null;
    return rounded;
}

function sanitizeOptionalClampedFloat(value: unknown, max: number): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n < 0) return null;
    const clamped = Math.min(n, max);
    return Math.round(clamped * 100) / 100;
}

function sanitizeOptionalClampedInt(value: unknown, max: number): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.min(Math.round(n), max);
}

function sanitizeClampedFloat(value: unknown, max: number): number {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    const clamped = Math.min(n, max);
    return Math.round(clamped * 100) / 100;
}

function sanitizeClampedInt(value: unknown, max: number): number {
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(Math.round(n), max);
}

/**
 * Sanitiza e limita todas as colunas numéricas de `set_logs` para evitar erros
 * PostgreSQL `22003` (numeric field overflow) caso o aluno digite valores acima do limite.
 */
export function sanitizeSetLogPayload(
    s: OfflineSetLog,
    fallbackCompletedAt: string
): Omit<OfflineSetLog, 'completed_at'> & { completed_at: string } {
    return {
        exercise_id: s.exercise_id,
        set_type: sanitizeSetType(s.set_type),
        set_order: sanitizeClampedInt(s.set_order, 999),
        weight_kg: sanitizeClampedFloat(s.weight_kg, 999.99),
        reps_completed: sanitizeClampedInt(s.reps_completed, 9999),
        rpe_actual: sanitizeOptionalRangeInt(s.rpe_actual, 1, 10),
        completed_at: s.completed_at || fallbackCompletedAt,
        time_completed: sanitizeOptionalClampedInt(s.time_completed, 86400),
        distance_completed: sanitizeOptionalClampedFloat(s.distance_completed, 999.99),
        speed_actual: sanitizeOptionalClampedFloat(s.speed_actual, 99.99),
        hiit_cycles_completed: sanitizeOptionalClampedInt(s.hiit_cycles_completed, 999),
        group_round: sanitizeOptionalClampedInt(s.group_round, 999),
        set_method: s.set_method || 'standard',
        micro_set_index: sanitizeOptionalClampedInt(s.micro_set_index, 999),
        execution_mode: s.execution_mode || 'standard',
        tempo_used: s.tempo_used ?? null,
        timer_mode: s.timer_mode || 'standard'
    };
}

/**
 * Salva um treino na fila offline quando não há conexão.
 * Limita a fila a MAX_OFFLINE_QUEUE_ITEMS (10).
 */
export function saveOfflineWorkout(payload: OfflineWorkoutPayload): { success: boolean; queueLength: number; error?: string } {
    try {
        const queue = getOfflineQueue();

        if (queue.length >= MAX_OFFLINE_QUEUE_ITEMS) {
            console.warn('[OfflineSync] Limite da fila atingido (10 treinos). Descartando o mais antigo.');
            queue.shift(); // Remove o mais antigo para dar lugar ao novo
        }

        const newItem: OfflineQueueItem = {
            id: 'sync_' + Date.now() + '_' + Math.random().toString(36).substring(2, 9),
            type: 'workout_complete',
            payload,
            createdAt: new Date().toISOString(),
            retryCount: 0
        };

        queue.push(newItem);
        persistOfflineQueue(queue);

        return {
            success: true,
            queueLength: queue.length
        };
    } catch (e: any) {
        console.error('[OfflineSync] Falha crítica ao salvar offline:', e);
        return {
            success: false,
            queueLength: 0,
            error: e.message || 'Erro ao persistir treino offline'
        };
    }
}

let isSyncing = false;

/**
 * Envia todos os treinos pendentes na fila para o Supabase.
 * Executado em ordem cronológica (FIFO).
 */
export async function flushOfflineQueue(): Promise<{ syncedCount: number; failedCount: number; errors: string[] }> {
    if (isSyncing) {
        return { syncedCount: 0, failedCount: 0, errors: ['Sincronização já em andamento'] };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { syncedCount: 0, failedCount: 0, errors: ['Dispositivo ainda offline'] };
    }

    const queue = getOfflineQueue();
    if (queue.length === 0) {
        return { syncedCount: 0, failedCount: 0, errors: [] };
    }

    isSyncing = true;
    let syncedCount = 0;
    let failedCount = 0;
    const errors: string[] = [];
    const remainingQueue: OfflineQueueItem[] = [];

    try {
        // Verifica e tenta renovar a sessão antes de enviar (quando auth estiver disponível)
        const authApi = (supabase as any)?.auth;
        if (authApi && typeof authApi.getSession === 'function') {
            try {
                const { data: sessionData } = await authApi.getSession();
                let activeSession = sessionData?.session ?? null;
                const isExpired = activeSession?.expires_at
                    ? activeSession.expires_at * 1000 <= Date.now() + 15000
                    : false;

                if ((!activeSession || isExpired) && typeof authApi.refreshSession === 'function') {
                    const { data: refreshed } = await authApi.refreshSession();
                    if (refreshed?.session) {
                        activeSession = refreshed.session;
                    }
                }

                if (!activeSession?.user) {
                    const sessionError = 'Sessão expirada. Saia da conta e entre novamente.';
                    const updatedQueue = queue.map(item => ({
                        ...item,
                        retryCount: (item.retryCount || 0) + 1,
                        lastError: sessionError
                    }));
                    persistOfflineQueue(updatedQueue);
                    return {
                        syncedCount: 0,
                        failedCount: queue.length,
                        errors: [sessionError]
                    };
                }
            } catch (authErr: any) {
                console.warn('[OfflineSync] Não foi possível validar/renovar sessão antes do envio:', authErr?.message || authErr);
            }
        }

        for (const item of queue) {
            let insertedLogId: string | null = null;
            try {
                const { workoutLog, setLogs, exerciseFeedbacks, exerciseSubstitutions } = item.payload;
                const sanitizedEffort = sanitizeOptionalRangeInt(workoutLog.effort_rating, 1, 10);

                // 1. Deduplicação / Idempotência: Checar se já existe um log idêntico no Supabase
                let logId: string | null = null;

                let query = (supabase.from('workout_logs') as any)
                    .select('id')
                    .eq('student_id', workoutLog.student_id)
                    .eq('started_at', workoutLog.started_at);

                if (workoutLog.workout_id) {
                    query = query.eq('workout_id', workoutLog.workout_id);
                } else {
                    query = query.is('workout_id', null);
                }

                const { data: existingLogs, error: checkError } = await query.limit(1);

                if (!checkError && existingLogs && existingLogs.length > 0) {
                    logId = existingLogs[0].id;
                    console.log(`[OfflineSync] Treino já registrado previamente (${logId}). Reutilizando cabeçalho.`);
                } else {
                    // Inserir novo cabeçalho do log
                    const insertHeader = async (workoutId: string | null) =>
                        (supabase.from('workout_logs') as any)
                            .insert({
                                student_id: workoutLog.student_id,
                                workout_id: workoutId,
                                started_at: workoutLog.started_at,
                                finished_at: workoutLog.finished_at,
                                effort_rating: sanitizedEffort,
                                feedback_notes: workoutLog.feedback_notes || null
                            })
                            .select()
                            .single();

                    let { data: logData, error: logError } = await insertHeader(workoutLog.workout_id);

                    // Fallback de FK (23503): se o treino original foi apagado/recriado, preserva o histórico com workout_id = null
                    if (logError?.code === '23503' && workoutLog.workout_id) {
                        console.warn(`[OfflineSync] workout_id ${workoutLog.workout_id} não existe mais (23503). Reenviando com workout_id = null.`);
                        const retryRes = await insertHeader(null);
                        logData = retryRes.data;
                        logError = retryRes.error;
                    }

                    if (logError || !logData) throw logError || new Error('Falha ao obter ID do log de treino');
                    logId = logData.id;
                    insertedLogId = logData.id;
                }

                // 2. Inserir set_logs vinculados
                if (setLogs && setLogs.length > 0 && logId) {
                    // Verificar se este log já possui sets inseridos para não duplicar séries em retentativas
                    const { count: existingSetsCount, error: countError } = await (supabase
                        .from('set_logs') as any)
                        .select('id', { count: 'exact', head: true })
                        .eq('workout_log_id', logId);

                    if (!countError && (!existingSetsCount || existingSetsCount === 0)) {
                        const setsToInsert = setLogs.map(s => ({
                            workout_log_id: logId,
                            ...sanitizeSetLogPayload(s, workoutLog.finished_at)
                        }));

                        const { error: setsError } = await (supabase
                            .from('set_logs') as any)
                            .insert(setsToInsert);

                        if (setsError) throw setsError;
                    }
                }

                // 3. Inserir feedbacks de exercício (se houver) — não bloqueante para não descartar o treino inteiro
                if (exerciseFeedbacks && exerciseFeedbacks.length > 0 && logId) {
                    const { count: existingFeedbacksCount, error: fbCountErr } = await (supabase
                        .from('exercise_feedback_logs') as any)
                        .select('id', { count: 'exact', head: true })
                        .eq('workout_log_id', logId);

                    if (!fbCountErr && (!existingFeedbacksCount || existingFeedbacksCount === 0)) {
                        const feedbacksToInsert = exerciseFeedbacks.map(f => ({
                            workout_log_id: logId,
                            exercise_id: f.exercise_id,
                            feedback_text: f.feedback_text
                        }));

                        const { error: feedbackError } = await (supabase
                            .from('exercise_feedback_logs') as any)
                            .insert(feedbacksToInsert);

                        if (feedbackError) {
                            console.warn('[OfflineSync] Falha não crítica ao inserir exercise_feedback_logs:', feedbackError);
                        }
                    }
                }

                // 4. Inserir substituições de exercícios (se houver) — deduplicadas e não bloqueantes
                if (exerciseSubstitutions && exerciseSubstitutions.length > 0 && logId) {
                    const { count: existingSubCount, error: subCountErr } = await (supabase
                        .from('workout_exercise_substitutions') as any)
                        .select('id', { count: 'exact', head: true })
                        .eq('workout_log_id', logId);

                    if (!subCountErr && (!existingSubCount || existingSubCount === 0)) {
                        const seenSubKeys = new Set<string>();
                        const uniqueSubs = exerciseSubstitutions.filter(sub => {
                            const key = `${sub.original_exercise_id}|${sub.substitute_exercise_id}`;
                            if (seenSubKeys.has(key)) return false;
                            seenSubKeys.add(key);
                            return true;
                        });

                        const subsToInsert = uniqueSubs.map(sub => ({
                            workout_log_id: logId,
                            workout_item_id: sub.workout_item_id ?? null,
                            original_exercise_id: sub.original_exercise_id,
                            substitute_exercise_id: sub.substitute_exercise_id,
                            reason: sub.reason ?? null
                        }));

                        let { error: subError } = await (supabase
                            .from('workout_exercise_substitutions') as any)
                            .insert(subsToInsert);

                        if (subError?.code === '23503') {
                            console.warn('[OfflineSync] FK inválida em workout_exercise_substitutions (23503). Reenviando com workout_item_id = null.');
                            const fallbackSubs = subsToInsert.map(s => ({ ...s, workout_item_id: null }));
                            const retrySubRes = await (supabase
                                .from('workout_exercise_substitutions') as any)
                                .insert(fallbackSubs);
                            subError = retrySubRes.error;
                        }

                        if (subError) {
                            console.warn('[OfflineSync] Falha não crítica ao inserir workout_exercise_substitutions (treino preservado):', subError);
                        }
                    }
                }

                syncedCount++;
            } catch (err: any) {
                console.error(`[OfflineSync] Erro ao sincronizar item ${item.id}:`, err);

                // Rollback: se inserimos um novo cabeçalho nesta execução e as séries principais falharam,
                // deletamos o cabeçalho recém-criado para não deixar registros órfãos sem séries no Supabase.
                if (insertedLogId) {
                    try {
                        await (supabase.from('workout_logs') as any).delete().eq('id', insertedLogId);
                        console.log(`[OfflineSync] Rollback efetuado para workout_log ${insertedLogId}`);
                    } catch (cleanupErr) {
                        console.error('[OfflineSync] Falha no rollback do workout_log órfão:', cleanupErr);
                    }
                }

                failedCount++;
                const errMsg = err?.message || 'Erro de rede ou Supabase';
                errors.push(errMsg);
                item.retryCount = (item.retryCount || 0) + 1;
                item.lastError = errMsg;

                // PROTEÇÃO CONTRA PERDA DE DADOS (CRÍTICO): NUNCA descartar treinos da fila do aluno!
                remainingQueue.push(item);
                if (item.retryCount >= MAX_SYNC_RETRIES) {
                    console.warn(`[OfflineSync] Item ${item.id} atingiu ${item.retryCount} tentativas mas foi preservado na fila para não perder histórico:`, item.lastError);
                }
            }
        }

        persistOfflineQueue(remainingQueue);
    } finally {
        isSyncing = false;
    }

    return { syncedCount, failedCount, errors };
}

/** Limpa toda a fila offline */
export function clearOfflineQueue(): void {
    try {
        localStorage.removeItem(OFFLINE_QUEUE_KEY);
        emitOfflineQueueUpdated();
    } catch (e) {
        console.error('[OfflineSync] Erro ao limpar fila:', e);
    }
}
