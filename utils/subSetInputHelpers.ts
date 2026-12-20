export function getSubSetRepsPlaceholder(
    setMethod: string | null | undefined,
    subIndex: number
): string {
    if (setMethod === 'muscle_round') {
        return '4';
    }
    if (setMethod === 'method_3_7') {
        return String(subIndex + 3);
    }
    return '';
}

export function resolveSubSetAutoFillReps(
    setMethod: string | null | undefined,
    subIndex: number,
    currentReps: string
): string {
    if (typeof currentReps === 'string' && currentReps.trim() !== '') {
        return currentReps;
    }
    if (setMethod === 'muscle_round') {
        return '4';
    }
    if (setMethod === 'method_3_7') {
        return String(subIndex + 3);
    }
    return '';
}

export function parseSubSetRepsForPersistence(reps: string | null | undefined): number | null {
    if (reps === null || reps === undefined) {
        return null;
    }
    const trimmed = String(reps).trim();
    if (trimmed === '') {
        return null;
    }
    const parsed = parseInt(trimmed, 10);
    return Number.isNaN(parsed) ? null : parsed;
}
