import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { groupExerciseSessions, GroupedExerciseSession } from '../../utils/workoutHistoryGrouper';
import { getSetTypeToken, getMethodToken, getExecutionModeToken } from '../../utils/specialSetTokens';
import { formatDateBR, formatTimeBR, getDayOfMonthSP } from '../../utils/dateTime';
import { useStudentDemo } from '../student/StudentDemoContext';

const formatTime = (seconds: number | string | null | undefined) => {
    if (seconds === null || seconds === undefined) return '-';
    const sec = parseInt(seconds.toString(), 10);
    if (isNaN(sec)) return '-';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
};

interface ExerciseHistoryModalProps {
    isOpen: boolean;
    onClose: () => void;
    exerciseId: string;
    exerciseName: string;
    studentId: string;
}

const ExerciseHistoryModal: React.FC<ExerciseHistoryModalProps> = ({
    isOpen,
    onClose,
    exerciseId,
    exerciseName,
    studentId,
}) => {
    const isDemo = useStudentDemo();
    const [sessions, setSessions] = useState<GroupedExerciseSession[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    useEffect(() => {
        let isMounted = true;

        if (!isDemo && isOpen && exerciseId && studentId) {
            fetchFullHistory(isMounted);
        }

        return () => {
            isMounted = false;
        };
    }, [isOpen, exerciseId, studentId]);

    const fetchFullHistory = async (isMounted: boolean) => {
        if (isDemo) return;
        try {
            setLoading(true);

            const fetchLogsByRelation = async (relation: 'set_logs' | 'exercise_feedback_logs') => {
                const selectSetLogs = relation === 'set_logs' ? 'set_logs!inner' : 'set_logs';
                const selectFeedbacks = relation === 'exercise_feedback_logs' ? 'exercise_feedback_logs!inner' : 'exercise_feedback_logs';
                const rows: any[] = [];
                let from = 0;
                const BATCH_SIZE = 1000;
                let hasMore = true;

                // Busca paginada contornando o limite max-rows do PostgREST sem cortes artificiais
                while (hasMore) {
                    const { data, error } = await supabase
                        .from('workout_logs')
                        .select(`
                            id,
                            started_at,
                            finished_at,
                            workout:workouts (name),
                            ${selectSetLogs} (
                                id,
                                exercise_id,
                                set_order,
                                weight_kg,
                                reps_completed,
                                rpe_actual,
                                set_type,
                                time_completed,
                                distance_completed,
                                speed_actual,
                                hiit_cycles_completed,
                                completed_at,
                                group_round,
                                set_method,
                                micro_set_index,
                                execution_mode,
                                tempo_used,
                                timer_mode,
                                exercise:exercises (
                                    exercise_type
                                )
                            ),
                            ${selectFeedbacks} (
                                exercise_id,
                                feedback_text
                            )
                        `)
                        .eq('student_id', studentId)
                        .eq('set_logs.exercise_id', exerciseId)
                        .eq('exercise_feedback_logs.exercise_id', exerciseId)
                        .order('finished_at', { ascending: false })
                        .range(from, from + BATCH_SIZE - 1);

                    if (error) throw error;

                    if (data && data.length > 0) {
                        rows.push(...data);
                        from += data.length;
                        hasMore = data.length === BATCH_SIZE;
                    } else {
                        hasMore = false;
                    }
                }

                return rows;
            };

            const [logsWithSets, logsWithFeedbackOnly] = await Promise.all([
                fetchLogsByRelation('set_logs'),
                fetchLogsByRelation('exercise_feedback_logs'),
            ]);

            // Mesclar e deduplicar por workout_logs.id preservando set_logs e exercise_feedback_logs
            const mergedById = new Map<string, any>();
            for (const log of [...logsWithSets, ...logsWithFeedbackOnly]) {
                if (!log?.id) continue;
                const existing = mergedById.get(log.id);
                if (!existing) {
                    mergedById.set(log.id, {
                        ...log,
                        set_logs: Array.isArray(log.set_logs) ? [...log.set_logs] : [],
                        exercise_feedback_logs: Array.isArray(log.exercise_feedback_logs)
                            ? [...log.exercise_feedback_logs]
                            : [],
                    });
                    continue;
                }
                const setIds = new Set(existing.set_logs.map((s: any) => s.id));
                for (const s of log.set_logs || []) {
                    if (s?.id && !setIds.has(s.id)) {
                        existing.set_logs.push(s);
                        setIds.add(s.id);
                    }
                }
                const fbKeys = new Set(
                    existing.exercise_feedback_logs.map((f: any) => `${f.exercise_id}:${f.feedback_text}`)
                );
                for (const f of log.exercise_feedback_logs || []) {
                    const key = `${f?.exercise_id}:${f?.feedback_text}`;
                    if (f && !fbKeys.has(key)) {
                        existing.exercise_feedback_logs.push(f);
                        fbKeys.add(key);
                    }
                }
            }

            if (!isMounted) return;

            const grouped = groupExerciseSessions(Array.from(mergedById.values()), exerciseId);
            setSessions(grouped);
        } catch (err) {
            if (isMounted) {
                setSessions([]);
            }
        } finally {
            if (isMounted) {
                setLoading(false);
            }
        }
    };

    if (!isOpen) return null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Histórico de execuções de ${exerciseName}`}
            className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-800 w-full max-w-lg rounded-3xl max-h-[85vh] flex flex-col shadow-2xl animate-slide-up"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-6 pt-5 pb-3 border-b border-slate-100 dark:border-slate-700/60 flex items-center justify-between">
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="text-xl font-bold text-slate-900 dark:text-white leading-tight">
                                Histórico
                            </h3>
                            {!loading && sessions.length > 0 && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-sky-100 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400">
                                    {sessions.length} {sessions.length === 1 ? 'sessão' : 'sessões'}
                                </span>
                            )}
                        </div>
                        <p className="text-[10px] font-bold text-sky-700 dark:text-sky-400 uppercase tracking-widest mt-0.5 truncate max-w-[280px] sm:max-w-sm">
                            {exerciseName}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Fechar histórico"
                        className="min-w-[44px] min-h-[44px] p-2 -mr-2 rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors flex items-center justify-center"
                    >
                        <span className="material-symbols-rounded" aria-hidden="true">
                            close
                        </span>
                    </button>
                </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                    {loading ? (
                        <div
                            className="flex flex-col items-center justify-center py-16 gap-3"
                            role="status"
                            aria-live="polite"
                        >
                            <div className="w-8 h-8 rounded-full border-2 border-sky-500 border-t-transparent animate-spin"></div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                                Carregando histórico completo...
                            </p>
                        </div>
                    ) : sessions.length === 0 ? (
                        <div className="text-center py-14 px-6">
                            <div className="w-16 h-16 bg-slate-50 dark:bg-slate-700/30 rounded-full flex items-center justify-center mx-auto mb-4">
                                <span
                                    className="material-symbols-rounded text-3xl text-slate-400"
                                    aria-hidden="true"
                                >
                                    history_toggle_off
                                </span>
                            </div>
                            <p className="text-sm text-slate-600 dark:text-slate-400 font-medium">
                                Nenhum registro anterior encontrado para este exercício.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {sessions.map((session) => {
                                const sessionDate = session.finishedAt
                                    ? new Date(session.finishedAt)
                                    : null;

                                return (
                                    <div
                                        key={session.sessionId}
                                        className="bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-200/70 dark:border-slate-700/60 overflow-hidden shadow-sm"
                                    >
                                        {/* Session Header */}
                                        <div className="px-4 py-3 bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200/50 dark:border-slate-700/50 flex items-center justify-between gap-3">
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <div className="w-8 h-8 rounded-lg bg-sky-500/10 dark:bg-sky-500/20 flex items-center justify-center shrink-0">
                                                    <span className="text-xs font-black text-sky-600 dark:text-sky-400">
                                                        {sessionDate ? (getDayOfMonthSP(sessionDate) ?? '-') : '-'}
                                                    </span>
                                                </div>
                                                <div className="min-w-0">
                                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 capitalize block truncate">
                                                        {sessionDate
                                                            ? formatDateBR(sessionDate, {
                                                                  weekday: 'long',
                                                                  day: 'numeric',
                                                                  month: 'short',
                                                              })
                                                            : 'Data não informada'}
                                                    </span>
                                                    <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block truncate">
                                                        {session.workoutName}
                                                    </span>
                                                </div>
                                            </div>

                                            {sessionDate && (
                                                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                                                    {!session.hasPerExerciseTime &&
                                                    session.startedAt &&
                                                    session.finishedAt &&
                                                    formatTimeBR(session.startedAt) &&
                                                    formatTimeBR(session.finishedAt) &&
                                                    formatTimeBR(session.startedAt) !== formatTimeBR(session.finishedAt)
                                                        ? `${formatTimeBR(session.startedAt)} - ${formatTimeBR(session.finishedAt)}`
                                                        : formatTimeBR(session.finishedAt)}
                                                </span>
                                            )}
                                        </div>

                                        {/* Sets List */}
                                        <div className="p-3 space-y-2">
                                            {session.sets.length === 0 ? (
                                                <p className="text-xs italic text-slate-500 dark:text-slate-400 px-1 py-1">
                                                    Nenhuma série marcada nesta sessão
                                                </p>
                                            ) : (
                                                session.sets.map((set, idx) => (
                                                <div
                                                    key={set.id}
                                                    className="flex items-center justify-between p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 shadow-xs"
                                                >
                                                    <div className="flex items-center gap-3">
                                                        <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                                                            {idx + 1}
                                                        </span>
                                                        <div className="flex flex-col">
                                                            <span className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
                                                                {set.exercise_type === 'cardio' ? (
                                                                    set.hiit_cycles_completed ? (
                                                                        <span className="text-slate-500 dark:text-slate-400 font-normal">
                                                                            HIIT: {set.hiit_cycles_completed} ciclos em {formatTime(set.time_completed)}
                                                                        </span>
                                                                    ) : (
                                                                        <>
                                                                            {set.distance_completed !== null && set.distance_completed !== undefined
                                                                                ? `${set.distance_completed}km`
                                                                                : '-'}
                                                                            <span className="text-slate-500 dark:text-slate-400 font-normal">
                                                                                {set.speed_actual ? ` a ${set.speed_actual}km/h` : ''}
                                                                                {set.time_completed ? ` em ${formatTime(set.time_completed)}` : ''}
                                                                            </span>
                                                                        </>
                                                                    )
                                                                ) : set.exercise_type === 'time' ? (
                                                                    <>
                                                                        {formatTime(set.time_completed)}
                                                                        {set.weight_kg ? (
                                                                            <span className="text-slate-500 dark:text-slate-400 font-normal">
                                                                                {' '}com {set.weight_kg}kg
                                                                            </span>
                                                                        ) : (
                                                                            ''
                                                                        )}
                                                                    </>
                                                                ) : (
                                                                    <>
                                                                        {set.weight_kg !== null && set.weight_kg !== undefined
                                                                            ? `${set.weight_kg}kg`
                                                                            : '-'}{' '}
                                                                        <span className="text-slate-500 dark:text-slate-400 font-normal">
                                                                            x {set.reps_completed ?? '-'}
                                                                        </span>
                                                                    </>
                                                                )}
                                                            </span>
                                                            <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                                                                <span className={`text-[9px] font-bold uppercase tracking-wide ${getSetTypeToken(set.set_type).textColor}`}>
                                                                    {getSetTypeToken(set.set_type).label}
                                                                </span>
                                                                {set.group_round && (
                                                                    <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                                                        Round {set.group_round}
                                                                    </span>
                                                                )}
                                                                {set.set_method && set.set_method !== 'standard' && (
                                                                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase border ${getMethodToken(set.set_method).badge}`}>
                                                                        {getMethodToken(set.set_method).shortLabel}
                                                                    </span>
                                                                )}
                                                                {set.execution_mode && set.execution_mode !== 'standard' && (
                                                                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase border ${getExecutionModeToken(set.execution_mode).badge}`}>
                                                                        {set.execution_mode === 'tempo' ? `TEMPO ${set.tempo_used || ''}` : getExecutionModeToken(set.execution_mode).shortLabel}
                                                                    </span>
                                                                )}
                                                                {set.micro_set_index && (
                                                                    <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold uppercase ${
                                                                        set.set_method === 'dropset' || set.set_type === 'dropset' || set.set_type === 'drop'
                                                                            ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300'
                                                                            : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                                                                    }`}>
                                                                        {set.set_method === 'dropset' || set.set_type === 'dropset' || set.set_type === 'drop'
                                                                            ? `Drop ${set.micro_set_index}`
                                                                            : `Sub ${set.micro_set_index}`}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {set.rpe_actual && (
                                                        <div className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/50 dark:border-slate-700/50">
                                                            <span className="text-[10px] font-black text-slate-500 dark:text-slate-400">
                                                                @{set.rpe_actual}
                                                            </span>
                                                        </div>
                                                    )}
                                                </div>
                                            ))
                                            )}
                                        </div>

                                        {/* Exercise Specific Feedback Footer */}
                                        {session.exerciseFeedback && (
                                            <div className="p-3 pt-0">
                                                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs flex items-start gap-2 text-amber-800 dark:text-amber-200">
                                                    <span
                                                        className="material-symbols-rounded text-base text-amber-500 shrink-0 mt-0.5"
                                                        aria-hidden="true"
                                                    >
                                                        comment
                                                    </span>
                                                    <div className="flex-1 min-w-0">
                                                        <span className="font-bold text-amber-700 dark:text-amber-300 block mb-0.5 text-[11px] uppercase tracking-wide">
                                                            Feedback do Exercício:
                                                        </span>
                                                        <p className="italic text-slate-700 dark:text-slate-200 text-xs leading-relaxed">
                                                            "{session.exerciseFeedback}"
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default ExerciseHistoryModal;
