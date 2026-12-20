import { describe, it, expect } from 'vitest';
import { groupExerciseSessions } from '../../utils/workoutHistoryGrouper';
import { groupSessionExercisesWithFeedbacks } from '../../utils/coachFeedbackFilters';

describe('Feedback escrito sem set_logs (regressão Matheus Rafael Treino D)', () => {
    const pulldownId = '296f9e97-4988-44b4-9fa6-1b995a07a22c';
    const bikeId = 'ac7b8a52-e280-4981-99a4-b50755401b38';

    it('groupExerciseSessions inclui sessão com feedback escrito mesmo sem set_logs do exercício', () => {
        const rawLogs = [
            {
                id: '653b1910-4e02-4628-8a9b-cb8c689cb512',
                started_at: '2026-12-18T20:48:32.231Z',
                finished_at: '2026-12-18T21:10:00.000Z',
                workout: { name: 'Treino D - Pull - Quinta' },
                set_logs: [
                    {
                        id: 'set-bike-1',
                        exercise_id: bikeId,
                        weight_kg: 0,
                        reps_completed: 0,
                        completed_at: '2026-12-18T21:05:00.000Z',
                    },
                ],
                exercise_feedback_logs: [
                    {
                        exercise_id: pulldownId,
                        feedback_text: 'Faço com dificuldade de execuçao, n sei mt.',
                    },
                ],
            },
        ];

        const sessions = groupExerciseSessions(rawLogs, pulldownId);
        expect(sessions).toHaveLength(1);
        expect(sessions[0].sets).toEqual([]);
        expect(sessions[0].exerciseFeedback).toBe('Faço com dificuldade de execuçao, n sei mt.');
        expect(sessions[0].workoutName).toBe('Treino D - Pull - Quinta');
    });

    it('groupExerciseSessions continua ignorando sessão sem set_logs e sem feedback do exercício', () => {
        const rawLogs = [
            {
                id: 'log-other',
                finished_at: '2026-12-18T21:10:00.000Z',
                workout: { name: 'Treino D' },
                set_logs: [
                    {
                        id: 'set-bike-1',
                        exercise_id: bikeId,
                    },
                ],
                exercise_feedback_logs: [],
            },
        ];

        expect(groupExerciseSessions(rawLogs, pulldownId)).toEqual([]);
    });

    it('groupSessionExercisesWithFeedbacks exibe exercícios com apenas feedback escrito na tela de Feedbacks', () => {
        const setLogs = [
            {
                id: 'set-bike-1',
                exercise_id: bikeId,
                exercise: { id: bikeId, name: 'Bike Estacionaria ', exercise_type: 'cardio' },
            },
        ];
        const exerciseFeedbackLogs = [
            {
                id: 'fb-pulldown',
                exercise_id: pulldownId,
                feedback_text: 'Faço com dificuldade de execuçao, n sei mt.',
                exercise: { id: pulldownId, name: 'Pulldown - Cabo', exercise_type: 'reps' },
            },
            {
                id: 'fb-bike',
                exercise_id: bikeId,
                feedback_text: 'Fiz esteira 15min',
                exercise: { id: bikeId, name: 'Bike Estacionaria ', exercise_type: 'cardio' },
            },
        ];

        const grouped = groupSessionExercisesWithFeedbacks(setLogs, exerciseFeedbackLogs);
        expect(grouped).toHaveLength(2);
        expect(grouped.find((g) => g.exerciseId === bikeId)?.sets).toHaveLength(1);
        const pulldownGroup = grouped.find((g) => g.exerciseId === pulldownId);
        expect(pulldownGroup).toBeDefined();
        expect(pulldownGroup?.name).toBe('Pulldown - Cabo');
        expect(pulldownGroup?.sets).toEqual([]);
    });
});
