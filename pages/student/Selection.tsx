import React, { useEffect, useState } from 'react';
import MainLayout from '../../components/Layout/MainLayout';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useStaleWorkoutDetector } from '../../utils/useStaleWorkoutDetector';
import { cacheSelectionWorkouts, getCachedSelectionWorkouts } from '../../utils/offlineCacheService';
import { notifyNetworkSuccess, notifyNetworkError } from '../../utils/useOnlineStatus';
import ConfirmDialog from '../../components/shared/ConfirmDialog';
import { getActiveWorkout, removeActiveWorkout } from '../../utils/activeWorkoutStorage';
import { useStudentDemo } from '../../components/student/StudentDemoContext';
import { STUDENT_DEMO_ROUTINE, STUDENT_DEMO_WORKOUTS } from '../../utils/studentDemoFixtures';
import { formatTimeBR } from '../../utils/dateTime';

export interface ParsedRoutineMeta {
    isJson: boolean;
    duration?: string;
    level?: string;
    frequency?: string;
    text?: string;
    formattedSummary: string;
}

export const parseRoutineMeta = (description?: string | null): ParsedRoutineMeta => {
    if (!description || typeof description !== 'string' || !description.trim()) {
        return { isJson: false, text: '', formattedSummary: '' };
    }

    const trimmed = description.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                const rawDuration = parsed.duration !== undefined && parsed.duration !== null ? String(parsed.duration).trim() : undefined;
                const rawLevel = parsed.level !== undefined && parsed.level !== null ? String(parsed.level).trim() : undefined;
                const rawFrequency = parsed.frequency !== undefined && parsed.frequency !== null ? String(parsed.frequency).trim() : undefined;
                const rawText = parsed.notes || parsed.description || parsed.text;

                const parts: string[] = [];
                if (rawDuration) {
                    const hasMin = /min/i.test(rawDuration);
                    parts.push(`Duração média: ${hasMin ? rawDuration : `${rawDuration} min`}`);
                }
                if (rawLevel) {
                    parts.push(`Nível: ${rawLevel}`);
                }
                if (rawFrequency) {
                    const hasWeekSuffix = /x|sem/i.test(rawFrequency);
                    parts.push(`Frequência: ${hasWeekSuffix ? rawFrequency : `${rawFrequency}x/sem`}`);
                }
                if (rawText && typeof rawText === 'string' && rawText.trim()) {
                    parts.push(rawText.trim());
                }

                return {
                    isJson: true,
                    duration: rawDuration || undefined,
                    level: rawLevel || undefined,
                    frequency: rawFrequency || undefined,
                    text: typeof rawText === 'string' ? rawText.trim() : undefined,
                    formattedSummary: parts.join(' • ')
                };
            }
        } catch {
            // Se falhar o parse JSON, trata como texto livre
        }
    }

    return {
        isJson: false,
        text: trimmed,
        formattedSummary: trimmed
    };
};

export const formatRoutineInfoToast = (description?: string | null, routineName?: string): string => {
    const meta = parseRoutineMeta(description);
    if (meta.formattedSummary) {
        return meta.formattedSummary;
    }
    return `Rotina prescrita: ${routineName || 'Treino Personalizado'}`;
};

export const resolveWorkoutDurationLabel = (workout: any, routineMeta?: ParsedRoutineMeta): string => {
    if (workout?.duration_minutes !== undefined && workout?.duration_minutes !== null && Number(workout.duration_minutes) > 0) {
        return `${Number(workout.duration_minutes)} min`;
    }
    if (routineMeta?.duration) {
        return /min/i.test(routineMeta.duration) ? routineMeta.duration : `${routineMeta.duration} min`;
    }
    return '~60 min';
};

const Selection: React.FC = () => {
    const isDemo = useStudentDemo();
    const { user } = useAuth();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(!isDemo);
    const [routine, setRoutine] = useState<any>(isDemo ? STUDENT_DEMO_ROUTINE : null);
    const [workouts, setWorkouts] = useState<any[]>(isDemo ? STUDENT_DEMO_WORKOUTS : []);
    const [activeWorkout, setActiveWorkout] = useState<any>(null);
    const [isDiscardModalOpen, setIsDiscardModalOpen] = useState(false);

    // Auto-finalização de treinos abandonados
    const { result: autoFinalizeResult } = useStaleWorkoutDetector(isDemo ? undefined : user?.id);

    useEffect(() => {
        if (autoFinalizeResult?.success) {
            setActiveWorkout(null);
            toast.success(
                `Seu treino de ontem foi salvo automaticamente ✅ (${autoFinalizeResult.completedSets}/${autoFinalizeResult.totalSets} séries)`,
                { duration: 5000 }
            );
        }
    }, [autoFinalizeResult]);

    useEffect(() => {
        if (isDemo) return;
        if (user?.id) {
            fetchRoutineAndWorkouts();
            const saved = getActiveWorkout(user.id);
            setActiveWorkout(saved);
        }
    }, [user?.id]);

    const handleConfirmDiscard = () => {
        if (isDemo) return;
        removeActiveWorkout(user?.id);
        setActiveWorkout(null);
        setIsDiscardModalOpen(false);
        toast.success('Treino descartado com sucesso.');
    };

    const [suggestedIndex, setSuggestedIndex] = useState(0);

    const fetchRoutineAndWorkouts = async () => {
        if (isDemo) return;
        if (!user?.id) return;
        try {
            // 0. Hidrata imediatamente do cache local se existir (Zero Loading Screen!)
            const cached = getCachedSelectionWorkouts(user.id);
            if (cached?.data) {
                setRoutine(cached.data.routine);
                setWorkouts(cached.data.workouts || []);
                setSuggestedIndex(cached.data.suggestedIndex || 0);
                setLoading(false);
            } else if (workouts.length === 0) {
                setLoading(true);
            }
            const { data: assignment, error: aError } = await supabase
                .from('student_assignments')
                .select(`
                    id,
                    routines (
                        id,
                        name,
                        description
                    )
                `)
                .eq('student_id', user!.id)
                .eq('is_active', true)
                .single();

            if (aError && aError.code !== 'PGRST116') throw aError;

            if (assignment?.routines) {
                setRoutine(assignment.routines);
                const { data: wData, error: wError } = await supabase
                    .from('workouts')
                    .select('*')
                    .eq('routine_id', (assignment.routines as any).id)
                    .order('order_index', { ascending: true });

                if (wError) throw wError;
                const sortedWorkouts = wData || [];
                setWorkouts(sortedWorkouts);

                let nextSuggestedIdx = 0;

                // Fetch last log to determine suggestion
                const { data: lastLog, error: lError } = await supabase
                    .from('workout_logs')
                    .select('workout_id')
                    .eq('student_id', user!.id)
                    .order('created_at', { ascending: false })
                    .limit(1)
                    .single();

                if (!lError && lastLog) {
                    const lastIdx = sortedWorkouts.findIndex(w => w.id === lastLog.workout_id);
                    if (lastIdx !== -1) {
                        nextSuggestedIdx = (lastIdx + 1) % sortedWorkouts.length;
                        setSuggestedIndex(nextSuggestedIdx);
                    }
                }

                // Grava no cache de leitura (TTL 8 dias)
                cacheSelectionWorkouts(user!.id, {
                    routine: assignment.routines,
                    workouts: sortedWorkouts,
                    suggestedIndex: nextSuggestedIdx
                });
                notifyNetworkSuccess();
            }

        } catch (error) {
            notifyNetworkError();
            console.warn('[Selection] Falha na busca online, verificando cache:', error);
            const cached = getCachedSelectionWorkouts(user!.id);
            if (cached?.data) {
                setRoutine(cached.data.routine);
                setWorkouts(cached.data.workouts || []);
                setSuggestedIndex(cached.data.suggestedIndex || 0);
            } else {
                console.error('Erro ao carregar treinos e sem cache:', error);
                toast.error('Sem conexão e sem treinos em cache.');
            }
        } finally {
            setLoading(false);
        }
    };

    const routineMeta = parseRoutineMeta(routine?.description);

    if (loading) return (
        <MainLayout>
            <div className="flex items-center justify-center h-[80vh]" role="status" aria-live="polite">
                <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin"></div>
                <span className="sr-only">Carregando treinos disponíveis...</span>
            </div>
        </MainLayout>
    );

    if (!routine) return (
        <MainLayout>
            <header className="sticky top-0 z-30 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md px-4 pt-safe-3 pb-3 flex items-center justify-between border-b border-slate-200 dark:border-white/5">
                <Link to="/student/dashboard" aria-label="Voltar para a tela inicial" className="min-w-[44px] min-h-[44px] p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center">
                    <span className="material-symbols-rounded text-slate-700 dark:text-slate-200" aria-hidden="true">arrow_back_ios_new</span>
                </Link>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white">Seleção de Treino</h1>
                <div className="w-10"></div>
            </header>
            <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center space-y-4">
                <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center text-slate-400 dark:text-slate-500">
                    <span className="material-symbols-rounded text-4xl" aria-hidden="true">fitness_center</span>
                </div>
                <div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-white">Nenhum treino ativo</h3>
                    <p className="text-slate-600 dark:text-slate-400 font-medium">Aguarde seu coach atribuir uma nova rotina.</p>
                </div>
                <Link to="/student/dashboard" aria-label="Voltar ao início" className="min-h-[44px] inline-flex items-center text-primary font-bold hover:underline px-4">Voltar ao Início</Link>
            </div>
        </MainLayout>
    );

    return (
        <MainLayout>
            {/* Ambient Background */}
            <div className="fixed inset-0 overflow-hidden pointer-events-none">
                <div className="absolute top-0 right-0 w-72 h-72 bg-sky-400/10 rounded-full blur-3xl"></div>
                <div className="absolute bottom-40 left-0 w-56 h-56 bg-blue-400/10 rounded-full blur-3xl"></div>
            </div>

            <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 px-4 pt-safe-3 pb-3 flex items-center justify-between border-b border-slate-200/50 dark:border-white/5">
                <Link to="/student/dashboard" aria-label="Voltar para a tela inicial" className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-sky-500 hover:border-sky-300 dark:hover:border-sky-600 transition-colors shadow-sm active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <span className="material-symbols-rounded text-xl" aria-hidden="true">arrow_back</span>
                </Link>
                <div className="flex-1 px-4 text-center">
                    <h1 className="text-base font-bold text-slate-900 dark:text-white truncate">{routine.name}</h1>
                    <p className="text-xs text-slate-600 dark:text-slate-300">Rotina Atual</p>
                </div>
                <button
                    type="button"
                    aria-label="Informações sobre a rotina"
                    onClick={() => toast(formatRoutineInfoToast(routine.description, routine.name), { icon: 'ℹ️' })}
                    className="w-11 h-11 min-w-[44px] min-h-[44px] p-2 -mr-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                    <span className="material-symbols-rounded" aria-hidden="true">info</span>
                </button>
            </header>

            <div className="relative p-4 space-y-6">
                {/* Active Workout Banner */}
                {activeWorkout && (
                    <div className="bg-slate-900 dark:bg-slate-800 rounded-3xl p-5 shadow-xl border border-white/5 animate-slide-up">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-sky-500/20 flex items-center justify-center text-sky-500 relative overflow-hidden">
                                <div className="absolute inset-0 bg-sky-500/10 animate-pulse"></div>
                                <span className="material-symbols-rounded text-2xl relative z-10" aria-hidden="true">timer</span>
                            </div>
                            <div className="flex-1">
                                <h4 className="text-white font-bold">Treino em andamento!</h4>
                                <p className="text-slate-400 text-xs text-left">Você tem um treino iniciado {formatTimeBR(activeWorkout.startTime)}.</p>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 mt-4">
                            <button
                                type="button"
                                onClick={() => setIsDiscardModalOpen(true)}
                                className="min-h-[44px] py-2.5 rounded-xl text-slate-400 font-bold text-sm bg-slate-800 hover:bg-slate-700 transition-colors border border-white/5 flex items-center justify-center whitespace-nowrap"
                            >
                                Descartar
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate(`/student/workout/${activeWorkout.workoutId}`)}
                                className="min-h-[44px] py-2.5 rounded-xl bg-sky-500 text-white font-bold text-sm shadow-lg shadow-sky-500/20 active:scale-[0.98] transition-all flex items-center justify-center whitespace-nowrap"
                            >
                                Continuar
                            </button>
                        </div>
                    </div>
                )}

                {/* Routine Info Header */}
                <div className="bg-gradient-to-br from-sky-500 to-blue-600 rounded-3xl p-6 text-white shadow-xl shadow-sky-500/20 relative overflow-hidden">
                    <div className="absolute top-0 right-0 p-4 opacity-10 pointer-events-none">
                        <span className="material-symbols-rounded text-9xl transform translate-x-4 -translate-y-4">fitness_center</span>
                    </div>
                    <div className="relative z-10">
                        <h2 className="font-bold text-2xl mb-1 font-display">Pronto para treinar?</h2>
                        <p className="text-blue-100 text-sm mb-4">Escolha seu treino de hoje e dê o seu melhor!</p>
                        <div className="flex flex-wrap items-center gap-2">
                            <div className="flex items-center gap-2 bg-white/20 backdrop-blur-md rounded-lg px-3 py-1.5 w-fit border border-white/10">
                                <span className="material-symbols-rounded text-sm text-yellow-300">local_fire_department</span>
                                <span className="text-xs font-bold">Foco total hoje!</span>
                            </div>
                            {routineMeta.level && (
                                <div className="flex items-center gap-1.5 bg-white/15 backdrop-blur-md rounded-lg px-3 py-1.5 w-fit border border-white/10">
                                    <span className="material-symbols-rounded text-sm text-sky-100">equalizer</span>
                                    <span className="text-xs font-bold">{routineMeta.level}</span>
                                </div>
                            )}
                            {routineMeta.frequency && (
                                <div className="flex items-center gap-1.5 bg-white/15 backdrop-blur-md rounded-lg px-3 py-1.5 w-fit border border-white/10">
                                    <span className="material-symbols-rounded text-sm text-sky-100" aria-hidden="true">calendar_month</span>
                                    <span className="text-xs font-bold tabular-nums">
                                        {/x|sem/i.test(routineMeta.frequency) ? routineMeta.frequency : `${routineMeta.frequency}x/sem`}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                <div className="flex justify-between items-end px-1">
                    <h3 className="font-bold text-lg text-slate-900 dark:text-white">Seus Treinos</h3>
                    <span className="text-xs text-slate-600 dark:text-slate-300 font-medium tabular-nums">{workouts.length} disponíveis</span>
                </div>

                <div className="space-y-4 pb-20">
                    {workouts.length === 0 ? (
                        <div className="text-center py-10 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                            <p className="text-slate-600 dark:text-slate-300">Esta rotina não tem treinos ainda.</p>
                        </div>
                    ) : (
                        workouts.map((workout, index) => {
                            const durationLabel = resolveWorkoutDurationLabel(workout, routineMeta);
                            return (
                                <Link
                                    data-tutorial-target={index === 0 ? '1' : undefined}
                                    key={workout.id}
                                    to={`/student/workout/${workout.id}`}
                                    aria-label={`Iniciar treino ${workout.name || index + 1}`}
                                    className="block group relative rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    {index === suggestedIndex && (
                                        <div className="absolute -top-3 left-4 bg-emerald-500 text-white text-[10px] font-bold px-3 py-1 rounded-full shadow-md z-10 flex items-center gap-1">
                                            <span className="material-symbols-rounded text-[12px]" aria-hidden="true">recommend</span>
                                            SUGESTÃO
                                        </div>
                                    )}
                                    <div className={`
                                        bg-white dark:bg-slate-800 rounded-2xl p-5 shadow-soft border-2 transition-all hover:shadow-lg active:scale-[0.98] flex items-center gap-5
                                        ${index === suggestedIndex
                                            ? 'border-emerald-500/30 dark:border-emerald-500/30 hover:border-emerald-500 ring-4 ring-emerald-500/5 dark:ring-emerald-500/10'
                                            : 'border-slate-100 dark:border-slate-700 hover:border-sky-500/50'
                                        }
                                    `}>
                                        <div className={`
                                            w-14 h-14 rounded-2xl flex items-center justify-center font-bold text-xl border
                                            ${index === suggestedIndex
                                                ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border-emerald-100 dark:border-emerald-800'
                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-100 dark:border-slate-700 group-hover:bg-primary/10 group-hover:text-primary group-hover:border-primary/20 transition-colors'
                                            }
                                        `}>
                                            {String.fromCharCode(65 + index)}
                                        </div>

                                        <div className="flex-1 min-w-0">
                                            <h4 className="font-bold text-lg text-slate-900 dark:text-white group-hover:text-primary transition-colors truncate">{workout.name}</h4>

                                            <div className="flex items-center gap-3 mt-1">
                                                <span className="inline-flex items-center text-xs text-slate-600 dark:text-slate-300 font-medium tabular-nums">
                                                    <span className="material-symbols-rounded text-[14px] mr-1 text-slate-500 dark:text-slate-400" aria-hidden="true">timer</span>
                                                    {durationLabel}
                                                </span>
                                                {workout.description && (
                                                    <span className="text-xs text-slate-600 dark:text-slate-300 truncate">
                                                        {workout.description}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                                            index === suggestedIndex
                                                ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-900/30'
                                                : 'text-slate-400 dark:text-slate-500 group-hover:text-primary group-hover:bg-primary/10'
                                        }`}>
                                            <span className="material-symbols-rounded" aria-hidden="true">arrow_forward_ios</span>
                                        </div>
                                    </div>
                                </Link>
                            );
                        })
                    )}
                </div>

                <ConfirmDialog
                    isOpen={isDiscardModalOpen}
                    title="Descartar treino em andamento?"
                    description="O progresso do treino iniciado será descartado permanentemente deste dispositivo."
                    confirmText="Sim, descartar"
                    cancelText="Continuar treino"
                    isDestructive={true}
                    onConfirm={handleConfirmDiscard}
                    onClose={() => setIsDiscardModalOpen(false)}
                />
            </div>
        </MainLayout>
    );
};

export default Selection;
