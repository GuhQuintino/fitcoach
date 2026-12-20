import { describe, it, expect } from 'vitest';
import {
    getSubSetRepsPlaceholder,
    resolveSubSetAutoFillReps,
    parseSubSetRepsForPersistence,
} from '../../utils/subSetInputHelpers';

describe('subSetInputHelpers (regressão Rest-Pause placeholder e auto-fill)', () => {
    it('deixa placeholder vazio para rest_pause, cluster e myo_reps', () => {
        expect(getSubSetRepsPlaceholder('rest_pause', 0)).toBe('');
        expect(getSubSetRepsPlaceholder('rest_pause', 1)).toBe('');
        expect(getSubSetRepsPlaceholder('cluster', 0)).toBe('');
        expect(getSubSetRepsPlaceholder('myo_reps', 0)).toBe('');
        expect(getSubSetRepsPlaceholder(null, 0)).toBe('');
    });

    it('preserva placeholders fixos para muscle_round (4) e method_3_7 (3..7)', () => {
        expect(getSubSetRepsPlaceholder('muscle_round', 0)).toBe('4');
        expect(getSubSetRepsPlaceholder('muscle_round', 5)).toBe('4');
        expect(getSubSetRepsPlaceholder('method_3_7', 0)).toBe('3');
        expect(getSubSetRepsPlaceholder('method_3_7', 4)).toBe('7');
    });

    it('não inventa repetições no auto-fill de rest_pause, cluster e myo_reps quando vazio', () => {
        expect(resolveSubSetAutoFillReps('rest_pause', 0, '')).toBe('');
        expect(resolveSubSetAutoFillReps('rest_pause', 1, '   ')).toBe('');
        expect(resolveSubSetAutoFillReps('cluster', 0, '')).toBe('');
        expect(resolveSubSetAutoFillReps('myo_reps', 0, '')).toBe('');
    });

    it('preserva repetições digitadas pelo usuário e auto-fill de métodos estruturados', () => {
        expect(resolveSubSetAutoFillReps('rest_pause', 0, '3')).toBe('3');
        expect(resolveSubSetAutoFillReps('muscle_round', 0, '')).toBe('4');
        expect(resolveSubSetAutoFillReps('method_3_7', 2, '')).toBe('5');
    });

    it('persiste null em vez de 0 quando sub-série está vazia', () => {
        expect(parseSubSetRepsForPersistence('')).toBeNull();
        expect(parseSubSetRepsForPersistence('   ')).toBeNull();
        expect(parseSubSetRepsForPersistence(null)).toBeNull();
        expect(parseSubSetRepsForPersistence('abc')).toBeNull();
        expect(parseSubSetRepsForPersistence('4')).toBe(4);
        expect(parseSubSetRepsForPersistence('12')).toBe(12);
    });
});
