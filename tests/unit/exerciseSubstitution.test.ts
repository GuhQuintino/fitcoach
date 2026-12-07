import { describe, it, expect } from 'vitest';
import {
    applyExerciseSubstitutionToItem,
    calculateMuscleSimilarity,
    extractExerciseSubstitutions,
    findSimilarExercises,
    getSubstitutionReasonLabel,
    mergeActiveWorkoutExercise,
    revertExerciseSubstitution,
    SubstitutableExercise,
    SubstitutableWorkoutItem
} from '../../utils/exerciseSubstitution';

describe('exerciseSubstitution', () => {
    describe('calculateMuscleSimilarity', () => {
        it('retorna score 1.0 e aprova guardrail para vetores idênticos', () => {
            const weights = { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 };
            const res = calculateMuscleSimilarity(weights, weights);

            expect(res.score).toBeCloseTo(1, 4);
            expect(res.jaccard).toBeCloseTo(1, 4);
            expect(res.cosine).toBeCloseTo(1, 4);
            expect(res.passesPrimaryGuardrail).toBe(true);
        });

        it('retorna alta similaridade (> 0.85) para variação leve de sinergistas', () => {
            const stiffHalter = { gluteos: 1, isquiotibiais: 1, lombar: 0.5, adutores: 0.25, antebraco: 0.25 };
            const stiffPolia = { gluteos: 1, isquiotibiais: 1, lombar: 0.25, adutores: 0.25, antebraco: 0.25 };

            const res = calculateMuscleSimilarity(stiffHalter, stiffPolia);
            expect(res.score).toBeGreaterThan(0.85);
            expect(res.passesPrimaryGuardrail).toBe(true);
        });

        it('bloqueia grupos musculares distintos no guardrail (Bíceps vs Tríceps e Panturrilha vs Quadríceps)', () => {
            const biceps = { biceps: 1 };
            const triceps = { triceps: 1 };
            expect(calculateMuscleSimilarity(biceps, triceps).passesPrimaryGuardrail).toBe(false);

            const panturrilha = { panturrilha: 1 };
            const quadriceps = { quadriceps: 1, gluteos: 0.75 };
            expect(calculateMuscleSimilarity(panturrilha, quadriceps).passesPrimaryGuardrail).toBe(false);
        });

        it('bloqueia exercício full_body de poluir exercício isolado', () => {
            const bicepsIsolado = { biceps: 1 };
            const burpeeFullBody = {
                quadriceps: 1,
                gluteos: 0.75,
                peitoral: 0.5,
                ombro_anterior: 0.5,
                biceps: 0.25
            };
            const res = calculateMuscleSimilarity(bicepsIsolado, burpeeFullBody);
            expect(res.passesPrimaryGuardrail).toBe(false);
        });
    });

    describe('findSimilarExercises', () => {
        const supinoBarra: SubstitutableExercise = {
            id: 'ex-supino-barra',
            name: 'Supino Reto - Barra',
            muscle_group: 'chest',
            exercise_type: 'reps',
            muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 }
        };

        const catalog: SubstitutableExercise[] = [
            supinoBarra,
            {
                id: 'ex-supino-halter',
                name: 'Supino Reto - Halteres',
                muscle_group: 'chest',
                exercise_type: 'reps',
                muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 }
            },
            {
                id: 'ex-supino-maquina',
                name: 'Supino Reto Máquina',
                muscle_group: 'chest',
                exercise_type: 'reps',
                muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 }
            },
            {
                id: 'ex-crucifixo',
                name: 'Crucifixo Reto - Halteres',
                muscle_group: 'chest',
                exercise_type: 'reps',
                muscle_weights: { peitoral: 1, ombro_anterior: 0.25 }
            },
            {
                id: 'ex-arquivado',
                name: 'Supino Arquivado',
                muscle_group: 'chest',
                exercise_type: 'reps',
                muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 },
                is_archived: true
            },
            {
                id: 'ex-cardio',
                name: 'Esteira',
                muscle_group: 'cardio',
                exercise_type: 'cardio',
                muscle_weights: { peitoral: 1, triceps: 0.5, ombro_anterior: 0.5 }
            },
            {
                id: 'ex-triceps-corda',
                name: 'Tríceps Polia - Corda',
                muscle_group: 'arms',
                exercise_type: 'reps',
                muscle_weights: { triceps: 1 }
            }
        ];

        it('filtra por tipo, exclui o próprio exercício, arquivados e excludeExerciseIds, ordenando por score', () => {
            const results = findSimilarExercises(supinoBarra, catalog, {
                excludeExerciseIds: ['ex-supino-maquina']
            });

            const ids = results.map((r) => r.exercise.id);
            expect(ids).not.toContain('ex-supino-barra');
            expect(ids).not.toContain('ex-supino-maquina');
            expect(ids).not.toContain('ex-arquivado');
            expect(ids).not.toContain('ex-cardio');
            expect(ids).not.toContain('ex-triceps-corda');
            expect(ids).toContain('ex-supino-halter');
            expect(results[0].similarityPct).toBe(100);
        });

        it('relaxa para >= 50% mantendo guardrail quando há menos de 3 matches estritos (>= 65%)', () => {
            const source: SubstitutableExercise = {
                id: 'src',
                name: 'Desenvolvimento',
                muscle_group: 'shoulders',
                exercise_type: 'reps',
                muscle_weights: { ombro_anterior: 1, ombro_lateral: 0.5, triceps: 0.5 }
            };
            const smallCatalog: SubstitutableExercise[] = [
                source,
                {
                    id: 'c1',
                    name: 'Elevação Frontal + Desenvolvimento',
                    muscle_group: 'shoulders',
                    exercise_type: 'reps',
                    muscle_weights: { ombro_anterior: 1, peitoral: 0.25 }
                }
            ];

            const results = findSimilarExercises(source, smallCatalog);
            expect(results).toHaveLength(1);
            expect(results[0].exercise.id).toBe('c1');
            expect(results[0].score).toBeGreaterThanOrEqual(0.5);
        });

        it('faz fallback por muscle_group + exercise_type quando o exercício não tem muscle_weights', () => {
            const stretch: SubstitutableExercise = {
                id: 'stretch-1',
                name: 'Alongamento Panturrilha',
                muscle_group: 'legs',
                exercise_type: 'time',
                muscle_weights: {}
            };
            const stretchCatalog: SubstitutableExercise[] = [
                stretch,
                {
                    id: 'stretch-2',
                    name: 'Alongamento Piriforme',
                    muscle_group: 'legs',
                    exercise_type: 'time',
                    muscle_weights: {}
                },
                {
                    id: 'stretch-reps',
                    name: 'Agachamento',
                    muscle_group: 'legs',
                    exercise_type: 'reps',
                    muscle_weights: { quadriceps: 1 }
                },
                {
                    id: 'stretch-abs',
                    name: 'Prancha',
                    muscle_group: 'abs',
                    exercise_type: 'time',
                    muscle_weights: {}
                }
            ];

            const results = findSimilarExercises(stretch, stretchCatalog);
            expect(results).toHaveLength(1);
            expect(results[0].exercise.id).toBe('stretch-2');
            expect(results[0].isFallbackMatch).toBe(true);
            expect(results[0].similarityPct).toBeNull();
        });

        it('filtra por busca textual ignorando acentos e maiúsculas', () => {
            const results = findSimilarExercises(supinoBarra, catalog, {
                searchQuery: 'maquina'
            });
            expect(results.map((r) => r.exercise.id)).toEqual(['ex-supino-maquina']);
        });
    });

    describe('transições de estado (substituição, encadeamento, restauração, merge e extração)', () => {
        const makeWorkoutItem = (): SubstitutableWorkoutItem => ({
            id: 'ex-a',
            workout_item_id: 'item-1',
            name: 'Supino Reto - Barra',
            video_url: '/a.gif',
            description: 'Desc A',
            muscle_group: 'chest',
            muscle_weights: { peitoral: 1, triceps: 0.5 },
            sets: [
                {
                    id: 'set-1',
                    type: 'working',
                    weight: '80',
                    reps: '10',
                    rpe: '8',
                    rest_seconds: 90,
                    completed: true,
                    completed_at: '2026-12-07T10:00:00.000Z',
                    weight_target: 80,
                    reps_target: '8-12',
                    rpe_target: '8',
                    prev_log: '80kg x 10',
                    set_method: 'dropset',
                    drops: [{ weight: '60', reps: '8', completed: true }]
                }
            ]
        });

        const exerciseB: SubstitutableExercise = {
            id: 'ex-b',
            name: 'Supino Reto - Halteres',
            video_url: '/b.gif',
            description: 'Desc B',
            muscle_group: 'chest',
            exercise_type: 'reps',
            muscle_weights: { peitoral: 1, triceps: 0.5 }
        };

        const exerciseC: SubstitutableExercise = {
            id: 'ex-c',
            name: 'Supino Reto Máquina',
            video_url: '/c.gif',
            description: 'Desc C',
            muscle_group: 'chest',
            exercise_type: 'reps',
            muscle_weights: { peitoral: 1, triceps: 0.5 }
        };

        it('preserva estrutura prescrita, limpa weight_target e progresso, e suporta troca encadeada A -> B -> C', () => {
            const itemA = makeWorkoutItem();
            const itemB = applyExerciseSubstitutionToItem(itemA, exerciseB, 'occupied');

            expect(itemB.id).toBe('ex-b');
            expect(itemB.substituted_from?.id).toBe('ex-a');
            expect(itemB.substitution_reason).toBe('occupied');
            expect(itemB.sets[0].reps_target).toBe('8-12');
            expect(itemB.sets[0].set_method).toBe('dropset');
            expect(itemB.sets[0].weight_target).toBeNull();
            expect(itemB.sets[0].prev_log).toBe('-');
            expect(itemB.sets[0].completed).toBe(false);
            expect(itemB.sets[0].weight).toBe('');
            expect(itemB.sets[0].drops?.[0].completed).toBe(false);

            const itemC = applyExerciseSubstitutionToItem(itemB, exerciseC, 'unavailable');
            expect(itemC.id).toBe('ex-c');
            expect(itemC.substituted_from?.id).toBe('ex-a');
            expect(itemC.substitution_reason).toBe('unavailable');

            // Trocar de volta para o exercício original A limpa substituted_from e restaura weight_target
            const backToA = applyExerciseSubstitutionToItem(itemC, {
                id: 'ex-a',
                name: 'Supino Reto - Barra',
                muscle_group: 'chest',
                exercise_type: 'reps',
                muscle_weights: { peitoral: 1, triceps: 0.5 }
            });
            expect(backToA.id).toBe('ex-a');
            expect(backToA.substituted_from).toBeUndefined();
            expect(backToA.sets[0].weight_target).toBe(80);
        });

        it('revertExerciseSubstitution restaura dados e weight_targets originais', () => {
            const itemA = makeWorkoutItem();
            const itemB = applyExerciseSubstitutionToItem(itemA, exerciseB, 'discomfort');
            const reverted = revertExerciseSubstitution(itemB);

            expect(reverted.id).toBe('ex-a');
            expect(reverted.name).toBe('Supino Reto - Barra');
            expect(reverted.substituted_from).toBeUndefined();
            expect(reverted.substitution_reason).toBeUndefined();
            expect(reverted.sets[0].weight_target).toBe(80);
        });

        it('mergeActiveWorkoutExercise preserva substituição ativa após recarregar página', () => {
            const freshFromServer = makeWorkoutItem();
            const substitutedSaved = applyExerciseSubstitutionToItem(freshFromServer, exerciseB, 'occupied');
            substitutedSaved.sets[0].weight = '32';
            substitutedSaved.sets[0].reps = '10';
            substitutedSaved.sets[0].completed = true;
            substitutedSaved.sets[0].prev_log = '30kg x 10';
            substitutedSaved.feedback = 'Fiz com halteres';

            const merged = mergeActiveWorkoutExercise(freshFromServer, substitutedSaved);
            expect(merged.id).toBe('ex-b');
            expect(merged.name).toBe('Supino Reto - Halteres');
            expect(merged.substituted_from?.id).toBe('ex-a');
            expect(merged.substitution_reason).toBe('occupied');
            expect(merged.sets[0].weight_target).toBeNull();
            expect(merged.sets[0].prev_log).toBe('30kg x 10');
            expect(merged.sets[0].weight).toBe('32');
            expect(merged.sets[0].completed).toBe(true);
            expect(merged.feedback).toBe('Fiz com halteres');
        });

        it('extractExerciseSubstitutions ignora substituições sem séries concluídas e deduplica', () => {
            const itemA = makeWorkoutItem();
            const subNotCompleted = applyExerciseSubstitutionToItem(itemA, exerciseB, 'occupied');
            const subCompleted = applyExerciseSubstitutionToItem(
                { ...itemA, workout_item_id: 'item-2' },
                exerciseC,
                'preference'
            );
            subCompleted.sets[0].completed = true;

            const payloads = extractExerciseSubstitutions([subNotCompleted, subCompleted]);
            expect(payloads).toEqual([
                {
                    workout_item_id: 'item-2',
                    original_exercise_id: 'ex-a',
                    substitute_exercise_id: 'ex-c',
                    reason: 'preference'
                }
            ]);
        });

        it('getSubstitutionReasonLabel resolve ids e textos legíveis', () => {
            expect(getSubstitutionReasonLabel('occupied')).toBe('Aparelho ocupado');
            expect(getSubstitutionReasonLabel('discomfort')).toBe('Desconforto / dor');
            expect(getSubstitutionReasonLabel('')).toBeNull();
            expect(getSubstitutionReasonLabel(null)).toBeNull();
        });
    });
});
