import { SUB_MUSCLE_LABELS, normalizeMuscleWeights } from './muscleUtils';

export const SUBSTITUTION_REASONS = [
    { id: 'occupied', label: 'Aparelho ocupado' },
    { id: 'unavailable', label: 'Sem equipamento' },
    { id: 'discomfort', label: 'Desconforto / dor' },
    { id: 'preference', label: 'Preferência' }
] as const;

export type SubstitutionReasonId = (typeof SUBSTITUTION_REASONS)[number]['id'];

export function getSubstitutionReasonLabel(reason?: string | null): string | null {
    if (!reason || !reason.trim()) return null;
    const trimmed = reason.trim();
    const matched = SUBSTITUTION_REASONS.find(
        (r) => r.id === trimmed || r.label.toLowerCase() === trimmed.toLowerCase()
    );
    return matched ? matched.label : trimmed;
}

export interface SubstitutableExercise {
    id: string;
    name: string;
    muscle_group?: string | null;
    exercise_type?: 'reps' | 'time' | 'cardio' | string | null;
    muscle_weights?: Record<string, number> | null;
    video_url?: string | null;
    description?: string | null;
    is_archived?: boolean | null;
}

export interface SubstitutedFromSnapshot {
    id: string;
    name: string;
    video_url: string;
    description: string;
    muscle_group?: string | null;
    muscle_weights?: Record<string, number>;
    original_weight_targets?: Record<string, number | null>;
}

export interface SimilarExerciseCandidate {
    exercise: SubstitutableExercise;
    similarityPct: number | null;
    score: number;
    isFallbackMatch: boolean;
    topMuscles: Array<{ key: string; label: string; weight: number }>;
}

export interface WorkoutExerciseSubstitutionPayload {
    workout_item_id?: string | null;
    original_exercise_id: string;
    substitute_exercise_id: string;
    reason: string | null;
}

export interface MuscleSimilarityResult {
    score: number;
    jaccard: number;
    cosine: number;
    passesPrimaryGuardrail: boolean;
}

export function normalizeSearchText(value: string): string {
    return value
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
}

export function getTopMuscles(
    weights: Record<string, number | null | undefined> | null | undefined,
    limit = 3
): Array<{ key: string; label: string; weight: number }> {
    const normalized = normalizeMuscleWeights(weights);
    return Object.entries(normalized)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
        .slice(0, limit)
        .map(([key, weight]) => ({
            key,
            label: SUB_MUSCLE_LABELS[key] || key,
            weight
        }));
}

export function calculateMuscleSimilarity(
    sourceWeights: Record<string, number | null | undefined> | null | undefined,
    candidateWeights: Record<string, number | null | undefined> | null | undefined
): MuscleSimilarityResult {
    const a = normalizeMuscleWeights(sourceWeights);
    const b = normalizeMuscleWeights(candidateWeights);
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);

    if (keysA.length === 0 || keysB.length === 0) {
        return {
            score: 0,
            jaccard: 0,
            cosine: 0,
            passesPrimaryGuardrail: false
        };
    }

    const allKeys = new Set([...keysA, ...keysB]);
    let minSum = 0;
    let maxSum = 0;
    let dot = 0;
    let magA = 0;
    let magB = 0;

    allKeys.forEach((key) => {
        const va = a[key] || 0;
        const vb = b[key] || 0;
        minSum += Math.min(va, vb);
        maxSum += Math.max(va, vb);
        dot += va * vb;
        magA += va * va;
        magB += vb * vb;
    });

    const jaccard = maxSum > 0 ? minSum / maxSum : 0;
    const cosine = magA > 0 && magB > 0 ? dot / (Math.sqrt(magA) * Math.sqrt(magB)) : 0;
    const score = 0.5 * jaccard + 0.5 * cosine;

    const maxA = Math.max(...Object.values(a));
    const sourcePrimaries = keysA.filter((k) => a[k] >= maxA * 0.75);
    const minRequiredCandidateWeight = Math.min(0.75, maxA * 0.75);
    const candidateActivatesSourcePrimary = sourcePrimaries.some(
        (k) => (b[k] || 0) >= minRequiredCandidateWeight
    );

    const maxB = Math.max(...Object.values(b));
    const candidatePrimaries = keysB.filter((k) => b[k] >= maxB * 0.75);
    const sourceContainsCandidateDominant = candidatePrimaries.some(
        (k) => (a[k] || 0) >= Math.min(0.5, maxA * 0.5)
    );

    const passesPrimaryGuardrail = candidateActivatesSourcePrimary && sourceContainsCandidateDominant;

    return {
        score,
        jaccard,
        cosine,
        passesPrimaryGuardrail
    };
}

export interface FindSimilarExercisesOptions {
    excludeExerciseIds?: string[];
    searchQuery?: string;
    minScore?: number;
    softMinScore?: number;
}

export function findSimilarExercises(
    sourceExercise: SubstitutableExercise,
    catalog: SubstitutableExercise[],
    options: FindSimilarExercisesOptions = {}
): SimilarExerciseCandidate[] {
    const {
        excludeExerciseIds = [],
        searchQuery = '',
        minScore = 0.65,
        softMinScore = 0.5
    } = options;

    const excludedSet = new Set(excludeExerciseIds);
    const sourceType = sourceExercise.exercise_type || 'reps';
    const normalizedSourceWeights = normalizeMuscleWeights(sourceExercise.muscle_weights);
    const hasSourceWeights = Object.keys(normalizedSourceWeights).length > 0;

    const eligibleCatalog = catalog.filter((candidate) => {
        if (!candidate || candidate.is_archived) return false;
        if (candidate.id === sourceExercise.id) return false;
        if (excludedSet.has(candidate.id)) return false;
        const candidateType = candidate.exercise_type || 'reps';
        return candidateType === sourceType;
    });

    let ranked: SimilarExerciseCandidate[] = [];

    if (hasSourceWeights) {
        const evaluated = eligibleCatalog
            .map((candidate) => {
                const sim = calculateMuscleSimilarity(normalizedSourceWeights, candidate.muscle_weights);
                return {
                    exercise: candidate,
                    similarityPct: Math.round(sim.score * 100),
                    score: sim.score,
                    isFallbackMatch: false,
                    topMuscles: getTopMuscles(candidate.muscle_weights),
                    passesPrimaryGuardrail: sim.passesPrimaryGuardrail
                };
            })
            .filter((item) => item.passesPrimaryGuardrail);

        const strictMatches = evaluated.filter((item) => item.score >= minScore);
        const selected =
            strictMatches.length >= 3
                ? strictMatches
                : evaluated.filter((item) => item.score >= softMinScore);

        ranked = selected
            .map(({ passesPrimaryGuardrail: _ignored, ...rest }) => rest)
            .sort((a, b) => b.score - a.score || a.exercise.name.localeCompare(b.exercise.name, 'pt-BR'));
    } else {
        const sourceGroup = sourceExercise.muscle_group || null;
        ranked = eligibleCatalog
            .filter((candidate) => (sourceGroup ? candidate.muscle_group === sourceGroup : true))
            .map((candidate) => ({
                exercise: candidate,
                similarityPct: null,
                score: 0,
                isFallbackMatch: true,
                topMuscles: getTopMuscles(candidate.muscle_weights)
            }))
            .sort((a, b) => a.exercise.name.localeCompare(b.exercise.name, 'pt-BR'));
    }

    const normalizedQuery = normalizeSearchText(searchQuery);
    if (!normalizedQuery) {
        return ranked;
    }

    return ranked.filter((item) => {
        const nameMatch = normalizeSearchText(item.exercise.name).includes(normalizedQuery);
        if (nameMatch) return true;
        return item.topMuscles.some((m) => normalizeSearchText(m.label).includes(normalizedQuery));
    });
}

export interface SubstitutableWorkoutSet {
    id: string;
    weight: string;
    reps: string;
    rpe: string;
    completed: boolean;
    completed_at?: string;
    reviewFields?: any;
    weight_target?: number | null;
    prev_log?: string;
    time_completed?: string;
    distance_completed?: string;
    speed_actual?: string;
    hiit_cycles_completed?: string;
    set_method?: string | null;
    drops?: Array<{
        weight: string;
        reps: string;
        completed: boolean;
        reviewFields?: any;
    }>;
    sub_sets_records?: Array<{
        index: number;
        reps: string;
        completed: boolean;
        reviewFields?: any;
    }>;
    [key: string]: any;
}

export interface SubstitutableWorkoutItem<TSet extends SubstitutableWorkoutSet = SubstitutableWorkoutSet> {
    id: string;
    workout_item_id: string;
    name: string;
    video_url: string;
    description: string;
    muscle_group?: string | null;
    muscle_weights?: Record<string, number>;
    substituted_from?: SubstitutedFromSnapshot;
    substitution_reason?: string | null;
    sets: TSet[];
    [key: string]: any;
}

function resetSetForExerciseSwap<TSet extends SubstitutableWorkoutSet>(
    set: TSet,
    weightTarget: number | null
): TSet {
    return {
        ...set,
        weight_target: weightTarget,
        prev_log: '-',
        weight: '',
        reps: '',
        rpe: '',
        completed: false,
        completed_at: undefined,
        reviewFields: undefined,
        time_completed: '',
        distance_completed: '',
        speed_actual: '',
        hiit_cycles_completed: '',
        drops: set.drops
            ? set.drops.map((drop) => ({
                ...drop,
                weight: '',
                reps: '',
                completed: false,
                reviewFields: undefined
            }))
            : undefined,
        sub_sets_records: set.sub_sets_records
            ? set.sub_sets_records.map((sub) => ({
                ...sub,
                reps:
                    set.set_method === 'muscle_round'
                        ? '4'
                        : set.set_method === 'method_3_7'
                            ? String(sub.index + 2)
                            : '',
                completed: false,
                reviewFields: undefined
            }))
            : undefined
    };
}

export function revertExerciseSubstitution<T extends SubstitutableWorkoutItem>(currentExercise: T): T {
    const snapshot = currentExercise.substituted_from;
    if (!snapshot) return currentExercise;

    return {
        ...currentExercise,
        id: snapshot.id,
        name: snapshot.name,
        video_url: snapshot.video_url || '',
        description: snapshot.description || '',
        muscle_group: snapshot.muscle_group ?? currentExercise.muscle_group ?? null,
        muscle_weights: normalizeMuscleWeights(snapshot.muscle_weights || {}),
        substituted_from: undefined,
        substitution_reason: undefined,
        sets: currentExercise.sets.map((set) =>
            resetSetForExerciseSwap(set, snapshot.original_weight_targets?.[set.id] ?? null)
        )
    };
}

export function applyExerciseSubstitutionToItem<T extends SubstitutableWorkoutItem>(
    currentExercise: T,
    replacement: SubstitutableExercise,
    reason?: string | null
): T {
    const existingSnapshot = currentExercise.substituted_from;
    const originalWeightTargets: Record<string, number | null> = {};
    if (!existingSnapshot) {
        currentExercise.sets.forEach((set) => {
            originalWeightTargets[set.id] = set.weight_target ?? null;
        });
    }

    const originalSnapshot: SubstitutedFromSnapshot = existingSnapshot || {
        id: currentExercise.id,
        name: currentExercise.name,
        video_url: currentExercise.video_url || '',
        description: currentExercise.description || '',
        muscle_group: currentExercise.muscle_group ?? null,
        muscle_weights: normalizeMuscleWeights(currentExercise.muscle_weights || {}),
        original_weight_targets: originalWeightTargets
    };

    if (replacement.id === originalSnapshot.id) {
        return revertExerciseSubstitution({
            ...currentExercise,
            substituted_from: originalSnapshot
        });
    }

    const cleanReason = reason && reason.trim() ? reason.trim() : null;

    return {
        ...currentExercise,
        id: replacement.id,
        name: replacement.name,
        video_url: replacement.video_url || '',
        description: replacement.description || '',
        muscle_group: replacement.muscle_group ?? currentExercise.muscle_group ?? null,
        muscle_weights: normalizeMuscleWeights(replacement.muscle_weights || {}),
        substituted_from: originalSnapshot,
        substitution_reason: cleanReason,
        sets: currentExercise.sets.map((set) => resetSetForExerciseSwap(set, null))
    };
}

export function mergeActiveWorkoutExercise<T extends SubstitutableWorkoutItem>(
    freshExercise: T,
    savedExercise: any
): T {
    if (!savedExercise) return freshExercise;

    const isSubstituted = Boolean(
        savedExercise.substituted_from &&
        savedExercise.id &&
        savedExercise.id !== freshExercise.id
    );

    const mergedSets = freshExercise.sets.map((set, idx) => {
        const savedSet = savedExercise.sets?.[idx];
        if (!savedSet) {
            return isSubstituted ? { ...set, weight_target: null, prev_log: '-' } : set;
        }

        return {
            ...set,
            weight_target: isSubstituted ? null : set.weight_target,
            prev_log: isSubstituted ? (savedSet.prev_log || '-') : set.prev_log,
            weight: savedSet.weight ?? '',
            reps: savedSet.reps ?? '',
            rpe: savedSet.rpe ?? '',
            reviewFields: savedSet.reviewFields,
            completed: Boolean(savedSet.completed),
            completed_at: savedSet.completed_at || undefined,
            time_completed: savedSet.time_completed || '',
            distance_completed: savedSet.distance_completed || '',
            speed_actual: savedSet.speed_actual || '',
            hiit_cycles_completed: savedSet.hiit_cycles_completed || '',
            drops: savedSet.drops || set.drops,
            sub_sets_records: savedSet.sub_sets_records || set.sub_sets_records
        };
    });

    if (isSubstituted) {
        return {
            ...freshExercise,
            id: savedExercise.id,
            name: savedExercise.name || freshExercise.name,
            video_url: savedExercise.video_url ?? '',
            description: savedExercise.description ?? '',
            muscle_group: savedExercise.muscle_group ?? freshExercise.muscle_group ?? null,
            muscle_weights: normalizeMuscleWeights(savedExercise.muscle_weights || {}),
            substituted_from: savedExercise.substituted_from,
            substitution_reason: savedExercise.substitution_reason ?? null,
            feedback: savedExercise.feedback || '',
            sets: mergedSets
        };
    }

    return {
        ...freshExercise,
        feedback: savedExercise.feedback || '',
        sets: mergedSets
    };
}

export function extractExerciseSubstitutions(
    exercises: Array<{
        id: string;
        workout_item_id?: string | null;
        substituted_from?: { id: string; name?: string } | null;
        substitution_reason?: string | null;
        sets: Array<{ completed?: boolean }>;
    }>
): WorkoutExerciseSubstitutionPayload[] {
    const seen = new Set<string>();
    const payloads: WorkoutExerciseSubstitutionPayload[] = [];

    exercises.forEach((ex) => {
        if (!ex.substituted_from?.id) return;
        if (ex.substituted_from.id === ex.id) return;
        if (!ex.sets.some((set) => Boolean(set.completed))) return;

        const dedupeKey = `${ex.substituted_from.id}:${ex.id}`;
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);

        payloads.push({
            workout_item_id: ex.workout_item_id || null,
            original_exercise_id: ex.substituted_from.id,
            substitute_exercise_id: ex.id,
            reason: ex.substitution_reason?.trim() || null
        });
    });

    return payloads;
}
