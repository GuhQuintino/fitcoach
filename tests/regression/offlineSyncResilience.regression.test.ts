import { describe, it, expect, beforeEach, vi } from 'vitest';

const state = vi.hoisted(() => ({
    store: {} as Record<string, string>,
    handlers: {
        workoutLogsSelect: vi.fn(),
        workoutLogsInsert: vi.fn(),
        workoutLogsDelete: vi.fn(),
        setLogsSelect: vi.fn(),
        setLogsInsert: vi.fn(),
        feedbacksSelect: vi.fn(),
        feedbacksInsert: vi.fn(),
        subsSelect: vi.fn(),
        subsInsert: vi.fn(),
        getSession: vi.fn(),
        refreshSession: vi.fn()
    }
}));

vi.mock('../../lib/supabaseClient', () => ({
    supabase: {
        auth: {
            getSession: () => state.handlers.getSession(),
            refreshSession: () => state.handlers.refreshSession()
        },
        from: (table: string) => {
            if (table === 'workout_logs') {
                return {
                    select: () => ({
                        eq: () => ({
                            eq: () => ({
                                eq: () => ({
                                    limit: () => state.handlers.workoutLogsSelect()
                                }),
                                is: () => ({
                                    limit: () => state.handlers.workoutLogsSelect()
                                })
                            })
                        })
                    }),
                    insert: (payload: any) => ({
                        select: () => ({
                            single: () => state.handlers.workoutLogsInsert(payload)
                        })
                    }),
                    delete: () => ({
                        eq: (col: string, val: string) => state.handlers.workoutLogsDelete(col, val)
                    })
                };
            }
            if (table === 'set_logs') {
                return {
                    select: () => ({
                        eq: () => state.handlers.setLogsSelect()
                    }),
                    insert: (payload: any) => state.handlers.setLogsInsert(payload)
                };
            }
            if (table === 'exercise_feedback_logs') {
                return {
                    select: () => ({
                        eq: () => state.handlers.feedbacksSelect()
                    }),
                    insert: (payload: any) => state.handlers.feedbacksInsert(payload)
                };
            }
            if (table === 'workout_exercise_substitutions') {
                return {
                    select: () => ({
                        eq: () => state.handlers.subsSelect()
                    }),
                    insert: (payload: any) => state.handlers.subsInsert(payload)
                };
            }
            throw new Error(`Unexpected table: ${table}`);
        }
    }
}));

(globalThis as any).localStorage = {
    getItem: (key: string) => state.store[key] ?? null,
    setItem: (key: string, value: string) => { state.store[key] = String(value); },
    removeItem: (key: string) => { delete state.store[key]; },
    clear: () => { state.store = {}; }
};

Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: true },
    configurable: true,
    writable: true
});

import {
    saveOfflineWorkout,
    flushOfflineQueue,
    getOfflineQueue,
    getLastSyncError,
    clearOfflineQueue,
    OfflineWorkoutPayload
} from '../../utils/offlineSyncService';

const basePayload: OfflineWorkoutPayload = {
    workoutLog: {
        student_id: 'student-1',
        workout_id: 'deleted-workout-id',
        started_at: '2026-12-22T12:00:00.000Z',
        finished_at: '2026-12-22T13:00:00.000Z',
        effort_rating: 8,
        feedback_notes: 'Treino salvo offline'
    },
    setLogs: [
        {
            exercise_id: 'ex-1',
            set_type: 'dropset',
            set_order: 0,
            weight_kg: 20,
            reps_completed: 10,
            rpe_actual: 8
        }
    ],
    exerciseFeedbacks: [
        { exercise_id: 'ex-1', feedback_text: 'Bom treino' }
    ],
    exerciseSubstitutions: [
        {
            workout_item_id: 'stale-item-id',
            original_exercise_id: 'ex-old',
            substitute_exercise_id: 'ex-new',
            reason: 'Equipamento ocupado'
        },
        {
            workout_item_id: 'stale-item-id-dup',
            original_exercise_id: 'ex-old',
            substitute_exercise_id: 'ex-new',
            reason: 'Duplicata'
        }
    ]
};

describe('REGRESSION TEST: Offline Sync Queue Resilience', () => {
    beforeEach(() => {
        state.store = {};
        clearOfflineQueue();
        vi.clearAllMocks();
        state.handlers.getSession.mockResolvedValue({
            data: {
                session: {
                    user: { id: 'student-1' },
                    expires_at: Math.floor(Date.now() / 1000) + 3600
                }
            }
        });
        state.handlers.refreshSession.mockResolvedValue({ data: { session: null } });
        state.handlers.workoutLogsSelect.mockResolvedValue({ data: [], error: null });
        state.handlers.workoutLogsDelete.mockResolvedValue({ error: null });
        state.handlers.setLogsSelect.mockResolvedValue({ count: 0, error: null });
        state.handlers.setLogsInsert.mockResolvedValue({ error: null });
        state.handlers.feedbacksSelect.mockResolvedValue({ count: 0, error: null });
        state.handlers.feedbacksInsert.mockResolvedValue({ error: null });
        state.handlers.subsSelect.mockResolvedValue({ count: 0, error: null });
        state.handlers.subsInsert.mockResolvedValue({ error: null });
    });

    it('deve fazer fallback para workout_id = null em erro 23503 sem perder o treino', async () => {
        state.handlers.workoutLogsInsert
            .mockResolvedValueOnce({ data: null, error: { code: '23503', message: 'foreign key violation' } })
            .mockResolvedValueOnce({ data: { id: 'log-created-1' }, error: null });

        saveOfflineWorkout(basePayload);
        const res = await flushOfflineQueue();

        expect(res.syncedCount).toBe(1);
        expect(res.failedCount).toBe(0);
        expect(getOfflineQueue()).toHaveLength(0);
        expect(state.handlers.workoutLogsInsert).toHaveBeenCalledTimes(2);
        expect(state.handlers.workoutLogsInsert.mock.calls[0][0].workout_id).toBe('deleted-workout-id');
        expect(state.handlers.workoutLogsInsert.mock.calls[1][0].workout_id).toBeNull();
    });

    it('nao deve fazer rollback do workout_log se workout_exercise_substitutions falhar (nao bloqueante)', async () => {
        state.handlers.workoutLogsInsert.mockResolvedValue({ data: { id: 'log-created-2' }, error: null });
        state.handlers.subsInsert
            .mockResolvedValueOnce({ error: { code: '23503', message: 'missing workout_item_id' } })
            .mockResolvedValueOnce({ error: { code: '42501', message: 'rls error' } });

        saveOfflineWorkout(basePayload);
        const res = await flushOfflineQueue();

        expect(res.syncedCount).toBe(1);
        expect(res.failedCount).toBe(0);
        expect(getOfflineQueue()).toHaveLength(0);
        expect(state.handlers.workoutLogsDelete).not.toHaveBeenCalled();
        // Verifica deduplicacao e fallback workout_item_id = null
        expect(state.handlers.subsInsert.mock.calls[0][0]).toHaveLength(1);
        expect(state.handlers.subsInsert.mock.calls[1][0][0].workout_item_id).toBeNull();
    });

    it('deve sanitizar valores invalidos em setLogs (NaN, negativos, rpe fora de 1..10 e dropset -> drop)', async () => {
        state.handlers.workoutLogsInsert.mockResolvedValue({ data: { id: 'log-created-3' }, error: null });

        saveOfflineWorkout({
            ...basePayload,
            workoutLog: {
                ...basePayload.workoutLog,
                effort_rating: 99
            },
            setLogs: [
                {
                    exercise_id: 'ex-1',
                    set_type: 'dropset',
                    set_order: -2,
                    weight_kg: Number.NaN,
                    reps_completed: -5,
                    rpe_actual: 15
                }
            ],
            exerciseSubstitutions: []
        });

        const res = await flushOfflineQueue();
        expect(res.syncedCount).toBe(1);
        expect(state.handlers.workoutLogsInsert.mock.calls[0][0].effort_rating).toBeNull();
        const insertedSet = state.handlers.setLogsInsert.mock.calls[0][0][0];
        expect(insertedSet.set_type).toBe('drop');
        expect(insertedSet.set_order).toBe(0);
        expect(insertedSet.weight_kg).toBe(0);
        expect(insertedSet.reps_completed).toBe(0);
        expect(insertedSet.rpe_actual).toBeNull();
    });

    it('deve resetar isSyncing apos erro e expor a mensagem via getLastSyncError()', async () => {
        state.handlers.workoutLogsInsert
            .mockResolvedValueOnce({ data: null, error: { code: '500', message: 'Erro simulado de rede' } })
            .mockResolvedValueOnce({ data: { id: 'log-created-4' }, error: null });

        saveOfflineWorkout({ ...basePayload, exerciseSubstitutions: [] });

        const firstAttempt = await flushOfflineQueue();
        expect(firstAttempt.syncedCount).toBe(0);
        expect(firstAttempt.failedCount).toBe(1);
        expect(getLastSyncError()).toBe('Erro simulado de rede');

        // Segunda tentativa não pode ficar travada por isSyncing=true
        const secondAttempt = await flushOfflineQueue();
        expect(secondAttempt.syncedCount).toBe(1);
        expect(secondAttempt.failedCount).toBe(0);
        expect(getLastSyncError()).toBeNull();
    });

    it('REGRESSAO DEIDISON: deve limitar campos numericos acima da precisao do Postgres (evita numeric field overflow)', async () => {
        state.handlers.workoutLogsInsert.mockResolvedValue({ data: { id: 'log-created-5' }, error: null });

        saveOfflineWorkout({
            ...basePayload,
            exerciseSubstitutions: [],
            setLogs: [
                {
                    exercise_id: 'ex-1',
                    set_type: 'working',
                    set_order: 0,
                    weight_kg: 120120,
                    reps_completed: 101010,
                    rpe_actual: 8,
                    time_completed: 999999,
                    distance_completed: 50000,
                    speed_actual: 9999,
                    hiit_cycles_completed: 5000,
                    group_round: 2000,
                    micro_set_index: 1500
                }
            ]
        });

        const res = await flushOfflineQueue();
        expect(res.syncedCount).toBe(1);
        expect(res.failedCount).toBe(0);
        expect(getOfflineQueue()).toHaveLength(0);

        const insertedSet = state.handlers.setLogsInsert.mock.calls[0][0][0];
        expect(insertedSet.weight_kg).toBe(999.99);
        expect(insertedSet.reps_completed).toBe(9999);
        expect(insertedSet.time_completed).toBe(86400);
        expect(insertedSet.distance_completed).toBe(999.99);
        expect(insertedSet.speed_actual).toBe(99.99);
        expect(insertedSet.hiit_cycles_completed).toBe(999);
        expect(insertedSet.group_round).toBe(999);
        expect(insertedSet.micro_set_index).toBe(999);
    });
});
