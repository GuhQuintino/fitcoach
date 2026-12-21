import React, { useEffect, useState } from 'react';
import MainLayout from '../../components/Layout/MainLayout';
import { supabase } from '../../lib/supabaseClient';
import { useAuth } from '../../contexts/AuthContext';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { SUB_MUSCLE_LABELS, normalizeMuscleWeights } from '../../utils/muscleUtils';
import {
    parseDateSafe,
    toLocalDateKeySP,
    getDatePartsSP,
    getDayOfMonthSP,
    formatMonthShortSP,
    formatMonthYearSP,
    formatWorkoutStartAndDuration,
} from '../../utils/dateTime';

const formatTime = (seconds: number | string | null | undefined) => {
    if (seconds === null || seconds === undefined) return '-';
    const sec = parseInt(seconds.toString());
    if (isNaN(sec)) return '-';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
};

const formatLocalDateKey = (dateInput: string | Date): string => {
    return toLocalDateKeySP(dateInput);
};

const History: React.FC = () => {
    const { user } = useAuth();
    const [loading, setLoading] = useState(true);
    const [logs, setLogs] = useState<any[]>([]);
    const [workouts, setWorkouts] = useState<any[]>([]);
    const [selectedDate, setSelectedDate] = useState<Date>(new Date());
    const [expandedLog, setExpandedLog] = useState<string | null>(null);
    const [highlightedLogId, setHighlightedLogId] = useState<string | null>(null);

    useEffect(() => {
        if (user?.id) {
            fetchLogs();
        }
    }, [user?.id]);

    const fetchLogs = async () => {
        try {
            setLoading(true);
            const { data, error } = await supabase
                .from('workout_logs')
                .select(`
                    *,
                    workout:workouts (name),
                    set_logs (
                        *,
                        exercise:exercises (id, name, muscle_weights, exercise_type)
                    ),
                    exercise_feedback_logs (
                        *
                    ),
                    workout_exercise_substitutions (
                        id,
                        original_exercise_id,
                        substitute_exercise_id,
                        reason,
                        original_exercise:exercises!workout_exercise_substitutions_original_exercise_id_fkey (id, name)
                    )
                `)
                .eq('student_id', user!.id)
                .order('started_at', { ascending: false });

            if (error) throw error;
            setLogs(data || []);

            // Buscar rotina ativa via student_assignments e treinos para cálculo de volume planejado
            const { data: assignmentData, error: assignmentError } = await supabase
                .from('student_assignments')
                .select('routine_id, routines(*)')
                .eq('student_id', user!.id)
                .eq('is_active', true)
                .maybeSingle();

            if (!assignmentError && assignmentData?.routine_id) {
                const { data: workoutsData, error: workoutsError } = await supabase
                    .from('workouts')
                    .select(`
                        *,
                        workout_items (
                            *,
                            exercise:exercises (*),
                            workout_sets (*)
                        )
                    `)
                    .eq('routine_id', assignmentData.routine_id)
                    .order('order_index');

                if (!workoutsError) {
                    setWorkouts(workoutsData || []);
                }
            }

        } catch (error) {
            console.error('Error fetching logs:', error);
        } finally {
            setLoading(false);
        }
    };

    // Calendar logic
    const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0, 12, 0, 0)).getUTCDate();
    const firstDayOfMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 1, 12, 0, 0)).getUTCDay();

    const selectedParts = getDatePartsSP(selectedDate);
    const currentYear = selectedParts ? selectedParts.year : selectedDate.getFullYear();
    const currentMonth = selectedParts ? selectedParts.month - 1 : selectedDate.getMonth();
    const totalDays = daysInMonth(currentYear, currentMonth);
    const startOffset = firstDayOfMonth(currentYear, currentMonth);

    const findLogForDay = (day: number) => {
        return logs.find(log => {
            const parts = getDatePartsSP(log.started_at);
            return parts !== null && parts.year === currentYear && parts.month === currentMonth + 1 && parts.day === day;
        });
    };

    const hasWorkout = (day: number) => Boolean(findLogForDay(day));

    const handleCalendarDayClick = (day: number) => {
        const targetLog = findLogForDay(day);
        if (!targetLog) return;

        setExpandedLog(targetLog.id);
        setHighlightedLogId(targetLog.id);

        const dateStr = formatLocalDateKey(targetLog.started_at);
        const el = document.getElementById(`history-log-${dateStr}`) || document.getElementById(`workout-log-card-${targetLog.id}`);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        window.setTimeout(() => {
            setHighlightedLogId(prev => (prev === targetLog.id ? null : prev));
        }, 2000);
    };

    const getWeeklyVolumeData = () => {
        if (!logs.length) return [];
        const weeks: { [key: string]: number } = {};

        const getWeekKey = (date: Date) => {
            const d = new Date(date);
            d.setHours(0, 0, 0, 0);
            d.setDate(d.getDate() + 4 - (d.getDay() || 7));
            const yearStart = new Date(d.getFullYear(), 0, 1);
            const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
            return `${d.getFullYear()}-W${weekNo}`;
        };

        // Last 5 weeks
        for (let i = 4; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - (i * 7));
            const weekKey = getWeekKey(d);
            weeks[weekKey] = 0;
        }

        logs.forEach(log => {
            const weekKey = getWeekKey(new Date(log.started_at));
            if (weeks[weekKey] !== undefined) {
                let workoutVolume = 0;
                log.set_logs?.forEach((set: any) => {
                    const w = parseFloat(set.weight_kg || set.weight) || 0;
                    const r = parseInt(set.reps_completed || set.reps) || 0;
                    workoutVolume += (w * r);
                });
                weeks[weekKey] += workoutVolume;
            }
        });

        return Object.entries(weeks).map(([, value], index) => ({
            name: index === 4 ? 'Atual' : `Sem ${index + 1}`,
            volume: value
        }));
    };

    const weeklyData = getWeeklyVolumeData();
    const latestVolume = weeklyData[weeklyData.length - 1]?.volume || 0;
    const prevVolume = weeklyData[weeklyData.length - 2]?.volume || 0;
    const diffPercent = prevVolume > 0 ? ((latestVolume - prevVolume) / prevVolume * 100).toFixed(1) : null;

    const getVolumeByMuscleForSelectedPeriod = () => {
        const muscleVolumes: Record<string, number> = {};

        // Se o aluno tiver treinos prescritos na rotina ativa, preferimos mostrar o volume prescrito planejado
        if (workouts && workouts.length > 0) {
            workouts.forEach(w => {
                w.workout_items?.forEach((item: any) => {
                    if (!item.exercise?.muscle_weights) return;
                    const weights = normalizeMuscleWeights(item.exercise.muscle_weights as Record<string, number>);
                    
                    // Conta séries de trabalho prescritas (working, failure, dropset, etc.)
                    const workingSetsCount = item.workout_sets?.filter((set: any) => 
                        ['working', 'failure', 'drop', 'dropset'].includes(set.type)
                    ).length || 0;

                    if (workingSetsCount > 0) {
                        Object.entries(weights).forEach(([muscle, weight]) => {
                            if (typeof weight === 'number') {
                                muscleVolumes[muscle] = (muscleVolumes[muscle] || 0) + (workingSetsCount * weight);
                            }
                        });
                    }
                });
            });

            return Object.entries(muscleVolumes).map(([muscle, totalSets]) => ({
                muscle,
                label: SUB_MUSCLE_LABELS[muscle] || muscle,
                sets: Math.round(totalSets * 10) / 10
            })).sort((a, b) => b.sets - a.sets);
        }

        const monthLogs = logs.filter(log => {
            const parts = getDatePartsSP(log.started_at);
            return parts !== null && parts.year === currentYear && parts.month === currentMonth + 1;
        });

        const activeWeeks = new Set<string>();

        monthLogs.forEach(log => {
            const date = parseDateSafe(toLocalDateKeySP(log.started_at));
            if (!date) return;
            const oneJan = new Date(Date.UTC(date.getUTCFullYear(), 0, 1, 12, 0, 0));
            const numberOfDays = Math.floor((date.getTime() - oneJan.getTime()) / (24 * 60 * 60 * 1000));
            const weekNum = Math.ceil((date.getUTCDay() + 1 + numberOfDays) / 7);
            activeWeeks.add(`${date.getUTCFullYear()}-W${weekNum}`);
        });

        const divisor = activeWeeks.size > 0 ? activeWeeks.size : 1;

        monthLogs.forEach(log => {
            log.set_logs?.forEach((set: any) => {
                const isWorkingSet = ['working', 'failure', 'drop', 'dropset'].includes(set.set_type);
                if (isWorkingSet && set.exercise?.muscle_weights) {
                    const weights = normalizeMuscleWeights(set.exercise.muscle_weights as Record<string, number>);
                    Object.entries(weights).forEach(([muscle, weight]) => {
                        if (typeof weight === 'number') {
                            muscleVolumes[muscle] = (muscleVolumes[muscle] || 0) + weight;
                        }
                    });
                }
            });
        });

        return Object.entries(muscleVolumes).map(([muscle, totalSets]) => ({
            muscle,
            label: SUB_MUSCLE_LABELS[muscle] || muscle,
            sets: Math.round((totalSets / divisor) * 10) / 10
        })).sort((a, b) => b.sets - a.sets);
    };

    const muscleVolumeData = getVolumeByMuscleForSelectedPeriod();

    return (
        <MainLayout>
            {/* Ambient Background */}
            <div className="fixed inset-0 overflow-hidden pointer-events-none">
                <div className="absolute top-0 right-0 w-72 h-72 bg-emerald-400/10 rounded-full blur-3xl"></div>
                <div className="absolute bottom-40 left-0 w-56 h-56 bg-sky-400/10 rounded-full blur-3xl"></div>
            </div>

            <header className="sticky top-0 z-30 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-100/50 dark:border-slate-800/50 shadow-sm px-6 pt-safe-4 pb-4 flex items-center justify-between">
                <div>
                    <h1 className="text-xl font-bold text-slate-900 dark:text-white font-display">Histórico</h1>
                    <p className="text-xs text-slate-600 dark:text-slate-300 font-medium mt-0.5">Seus treinos realizados</p>
                </div>
                <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500/20 to-sky-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold border border-emerald-200/50 dark:border-emerald-700/50 tabular-nums">
                    {logs.length}
                </div>
            </header>

            <div className="relative px-5 py-6 space-y-6 pb-24">
                {/* Weekly Volume Chart */}
                <section className="bg-white dark:bg-slate-800 p-6 rounded-[2.5rem] shadow-soft border border-slate-100 dark:border-slate-700 animate-slide-up">
                    <div className="flex items-center justify-between mb-6">
                        <div>
                            <p className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest mb-1">Volume Total semanal</p>
                            <h3 className="text-xl font-black text-slate-900 dark:text-white">Evolução 30 dias</h3>
                        </div>
                        {diffPercent && (
                            <div className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-[10px] font-black tabular-nums ${parseFloat(diffPercent) >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>
                                <span className="material-symbols-rounded text-sm" aria-hidden="true">{parseFloat(diffPercent) >= 0 ? 'trending_up' : 'trending_down'}</span>
                                {parseFloat(diffPercent) >= 0 ? '+' : ''}{diffPercent}%
                            </div>
                        )}
                    </div>

                    <div className="h-40 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={weeklyData}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-slate-200, #f1f5f9)" />
                                <XAxis
                                    dataKey="name"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fontSize: 10, fill: 'var(--color-slate-400, #94a3b8)', fontWeight: 600 }}
                                    dy={10}
                                />
                                <YAxis hide domain={[0, 'auto']} />
                                <Tooltip
                                    cursor={{ fill: 'rgba(14, 165, 233, 0.08)' }}
                                    content={({ active, payload, label }) => {
                                        if (active && payload && payload.length) {
                                            return (
                                                <div className="bg-white dark:bg-slate-800 p-2.5 rounded-2xl shadow-elevated border border-slate-100 dark:border-slate-700 text-xs">
                                                    <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider mb-0.5">{label}</p>
                                                    <p className="font-black text-slate-900 dark:text-white flex items-center gap-1.5 tabular-nums">
                                                        <span className="w-2 h-2 rounded-full bg-primary inline-block"></span>
                                                        {Math.round(Number(payload[0].value)).toLocaleString()} kg
                                                    </p>
                                                </div>
                                            );
                                        }
                                        return null;
                                    }}
                                />
                                <Bar dataKey="volume" radius={[6, 6, 6, 6]} barSize={40}>
                                    {weeklyData.map((_, index) => (
                                        <Cell
                                            key={`cell-${index}`}
                                            fill={index === weeklyData.length - 1 ? 'var(--color-primary, #0ea5e9)' : 'var(--color-primary-light, #bae6fd)'}
                                        />
                                    ))}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </section>

                {/* Volume Semanal por Músculo Card */}
                <section className="bg-white dark:bg-slate-800 p-6 rounded-[2.5rem] shadow-soft border border-slate-100 dark:border-slate-700">
                    <div className="mb-4">
                        <p className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest mb-1">Volume de Séries de Trabalho</p>
                        <h3 className="text-xl font-black text-slate-900 dark:text-white">Volume Semanal por Músculo</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                            {workouts && workouts.length > 0
                                ? "Séries de trabalho prescritas por semana na rotina ativa"
                                : "Média de séries por semana no mês selecionado"}
                        </p>
                    </div>
                    
                    {muscleVolumeData.length === 0 ? (
                        <p className="text-xs text-slate-600 dark:text-slate-400 italic py-2">Nenhum volume registrado para este período.</p>
                    ) : (
                        <div className="space-y-3 mt-4">
                            {muscleVolumeData.map(({ muscle, label, sets }) => {
                                const maxSets = Math.max(...muscleVolumeData.map(m => m.sets), 1);
                                const percent = (sets / maxSets) * 100;
                                return (
                                    <div key={muscle} className="space-y-1">
                                        <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                                            <span>{label}</span>
                                            <span className="text-sky-600 dark:text-sky-400 tabular-nums">{sets} {sets === 1 ? 'série' : 'séries'}</span>
                                        </div>
                                        <div className="w-full bg-slate-100 dark:bg-slate-700 h-2.5 rounded-full overflow-hidden">
                                            <div 
                                                className="bg-gradient-to-r from-sky-500 to-emerald-500 h-full rounded-full transition-all duration-500" 
                                                style={{ width: `${percent}%` }}
                                            ></div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* Calendar Card */}
                <div className="bg-white dark:bg-slate-800 rounded-3xl p-5 shadow-soft border border-slate-100 dark:border-slate-700">
                    <div className="flex items-center justify-between mb-6 px-1">
                        <div>
                            <h2 className="font-bold text-slate-800 dark:text-white capitalize">
                                {formatMonthYearSP(selectedDate)}
                            </h2>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300">Toque em um dia com treino para abrir o registro</p>
                        </div>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setSelectedDate(new Date(Date.UTC(currentYear, currentMonth - 1, 1, 12, 0, 0)))}
                                aria-label="Mês anterior"
                                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-primary transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                                <span className="material-symbols-rounded" aria-hidden="true">chevron_left</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setSelectedDate(new Date(Date.UTC(currentYear, currentMonth + 1, 1, 12, 0, 0)))}
                                aria-label="Próximo mês"
                                className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl bg-slate-50 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-primary transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                                <span className="material-symbols-rounded" aria-hidden="true">chevron_right</span>
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-7 gap-1 text-center mb-2">
                        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
                            <span key={i} className="text-[10px] font-bold text-slate-600 dark:text-slate-300">{d}</span>
                        ))}
                    </div>

                    <div className="grid grid-cols-7 gap-1">
                        {Array.from({ length: startOffset }).map((_, i) => (
                            <div key={`empty-${i}`} className="h-10"></div>
                        ))}
                        {Array.from({ length: totalDays }).map((_, i) => {
                            const day = i + 1;
                            const active = hasWorkout(day);
                            const todayParts = getDatePartsSP(new Date());
                            const isToday = todayParts !== null && day === todayParts.day && currentMonth === todayParts.month - 1 && currentYear === todayParts.year;

                            const dayThemeClass = isToday
                                ? 'bg-primary text-white shadow-lg shadow-primary/30'
                                : active
                                    ? 'bg-sky-50 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/40 cursor-pointer active:scale-95 transition-all'
                                    : 'text-slate-700 dark:text-slate-300';

                            if (active) {
                                return (
                                    <button
                                        key={day}
                                        type="button"
                                        onClick={() => handleCalendarDayClick(day)}
                                        aria-label={`Ver treino do dia ${day}`}
                                        className={`h-10 min-h-[40px] flex items-center justify-center rounded-xl text-sm font-bold relative tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${dayThemeClass}`}
                                    >
                                        {day}
                                        <span className={`absolute bottom-1 w-1 h-1 rounded-full ${isToday ? 'bg-white' : 'bg-sky-500'}`}></span>
                                    </button>
                                );
                            }

                            return (
                                <div
                                    key={day}
                                    className={`h-10 flex items-center justify-center rounded-xl text-sm font-bold relative tabular-nums ${dayThemeClass}`}
                                >
                                    {day}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {loading ? (
                    <div className="text-center py-10" role="status" aria-live="polite">
                        <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto"></div>
                        <span className="sr-only">Carregando histórico de treinos...</span>
                    </div>
                ) : logs.length === 0 ? (
                    <div className="text-center py-12 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                        <span className="material-symbols-rounded text-4xl text-slate-400 dark:text-slate-500 mb-2" aria-hidden="true">history</span>
                        <p className="text-slate-600 dark:text-slate-400 font-medium">Nenhum treino registrado.</p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <h3 className="font-bold text-slate-900 dark:text-white px-1">Treinos Recentes</h3>
                        {logs.map((log, logIdx) => {
                            const dateKey = formatLocalDateKey(log.started_at);
                            const isFirstOfDate = logs.findIndex(l => formatLocalDateKey(l.started_at) === dateKey) === logIdx;
                            const isHighlighted = highlightedLogId === log.id;

                            return (
                                <div
                                    key={log.id}
                                    id={isFirstOfDate ? `history-log-${dateKey}` : `workout-log-card-${log.id}`}
                                    data-log-card-id={`workout-log-card-${log.id}`}
                                    className={`bg-white dark:bg-slate-800 rounded-3xl overflow-hidden shadow-soft border transition-all duration-300 ${
                                        isHighlighted
                                            ? 'border-primary ring-2 ring-primary/40'
                                            : 'border-slate-100 dark:border-slate-700'
                                    }`}
                                >
                                    <button
                                        type="button"
                                        aria-expanded={expandedLog === log.id}
                                        aria-controls={`log-details-${log.id}`}
                                        aria-label={`Ver detalhes do treino ${log.workout?.name || 'sem nome'}`}
                                        onClick={() => setExpandedLog(expandedLog === log.id ? null : log.id)}
                                        className="w-full p-5 flex items-center gap-4 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                    >
                                        <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-slate-900 flex flex-col items-center justify-center text-slate-600 dark:text-slate-300">
                                            <span className="text-[10px] font-black uppercase leading-none">{formatMonthShortSP(log.started_at)}</span>
                                            <span className="text-lg font-black leading-tight text-slate-900 dark:text-white tabular-nums">{getDayOfMonthSP(log.started_at) ?? '-'}</span>
                                        </div>

                                        <div className="flex-1 min-w-0">
                                            <h3 className="font-bold text-slate-900 dark:text-white truncate">{log.workout?.name || 'Treino s/ nome'}</h3>
                                            <div className="flex items-center gap-3 mt-1 text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest tabular-nums">
                                                <span className="flex items-center gap-1">
                                                    <span className="material-symbols-rounded text-[14px]" aria-hidden="true">schedule</span>
                                                    {formatWorkoutStartAndDuration(log.started_at, log.finished_at)}
                                                </span>
                                                <span className="flex items-center gap-1">
                                                    <span className="material-symbols-rounded text-[14px]" aria-hidden="true">fitness_center</span>
                                                    {log.effort_rating || 0}/10 Esforço
                                                </span>
                                            </div>
                                        </div>

                                        <div className={`text-slate-500 dark:text-slate-400 transition-transform duration-300 ${expandedLog === log.id ? 'rotate-90' : ''}`}>
                                            <span className="material-symbols-rounded" aria-hidden="true">chevron_right</span>
                                        </div>
                                    </button>

                                    {expandedLog === log.id && (
                                        <div id={`log-details-${log.id}`} className="px-5 pb-6 pt-2 space-y-4 border-t border-slate-50 dark:border-slate-700/50 animate-fade-in">
                                            {/* Feedback Note */}
                                            {log.feedback_notes && (
                                                <div className="bg-sky-50 dark:bg-sky-900/10 p-4 rounded-2xl border border-sky-100 dark:border-sky-900/20">
                                                    <span className="text-[10px] font-black text-sky-600 dark:text-sky-400 uppercase tracking-widest block mb-1">Seu Feedback</span>
                                                    <p className="text-sm text-slate-600 dark:text-slate-300 italic">"{log.feedback_notes}"</p>
                                                </div>
                                            )}

                                            {/* Exercises Breakdown */}
                                            <div className="space-y-4">
                                                {(() => {
                                                    const grouped = log.set_logs.reduce((acc: any, set: any) => {
                                                        const key = set.exercise_id || set.exercise?.name || 'unknown';
                                                        if (!acc[key]) {
                                                            acc[key] = {
                                                                exerciseId: set.exercise_id,
                                                                name: set.exercise?.name || 'Exercício',
                                                                sets: []
                                                            };
                                                        }
                                                        acc[key].sets.push(set);
                                                        return acc;
                                                    }, {});

                                                    return Object.values(grouped).map((group: any) => {
                                                        const { exerciseId, name: exerciseName, sets } = group;
                                                        const substitution = (log.workout_exercise_substitutions || []).find(
                                                            (s: any) => s.substitute_exercise_id === exerciseId
                                                        );
                                                        const origEx = Array.isArray(substitution?.original_exercise)
                                                            ? substitution.original_exercise[0]
                                                            : substitution?.original_exercise;

                                                        return (
                                                            <div key={exerciseId || exerciseName}>
                                                                <div className="mb-2 px-1">
                                                                    <h4 className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest">{exerciseName}</h4>
                                                                    {substitution && (
                                                                        <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 text-[11px] font-bold">
                                                                            <span className="material-symbols-rounded text-sm" aria-hidden="true">swap_horiz</span>
                                                                            Substituiu: {origEx?.name || 'Exercício original'}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="space-y-1">
                                                                    {sets.map((set: any, idx: number) => (
                                                                        <div key={set.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-900/30 text-sm tabular-nums">
                                                                            <div className="flex items-center gap-3">
                                                                                <span className="w-5 h-5 rounded-md bg-white dark:bg-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-600 dark:text-slate-300">{idx + 1}</span>
                                                                                {set.exercise?.exercise_type === 'cardio' ? (
                                                                                    <span className="font-bold text-slate-700 dark:text-slate-200">
                                                                                        {set.hiit_cycles_completed ? (
                                                                                            <span className="text-slate-600 dark:text-slate-300 font-normal">HIIT: {set.hiit_cycles_completed} ciclos em {formatTime(set.time_completed)}</span>
                                                                                        ) : (
                                                                                            <>
                                                                                                {set.distance_completed !== null && set.distance_completed !== undefined ? `${set.distance_completed}km` : '-'} 
                                                                                                <span className="text-slate-600 dark:text-slate-300 font-normal">
                                                                                                    {set.speed_actual ? ` a ${set.speed_actual}km/h` : ''}
                                                                                                    {set.time_completed ? ` em ${formatTime(set.time_completed)}` : ''}
                                                                                                </span>
                                                                                            </>
                                                                                        )}
                                                                                    </span>
                                                                                ) : set.exercise?.exercise_type === 'time' ? (
                                                                                    <span className="font-bold text-slate-700 dark:text-slate-200">
                                                                                        {formatTime(set.time_completed)} 
                                                                                        {set.weight_kg ? <span className="text-slate-600 dark:text-slate-300 font-normal"> com {set.weight_kg}kg</span> : ''}
                                                                                    </span>
                                                                                ) : (
                                                                                    <span className="font-bold text-slate-700 dark:text-slate-200">
                                                                                        {set.weight_kg}kg <span className="text-slate-600 dark:text-slate-300 font-normal">x {set.reps_completed}</span>
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            {set.rpe_actual && (
                                                                                <span className="text-[10px] font-black text-slate-600 dark:text-slate-300">@{set.rpe_actual}</span>
                                                                            )}
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                                {/* Feedback individual do exercício */}
                                                                {(() => {
                                                                    const feedback = log.exercise_feedback_logs?.find(
                                                                        (f: any) => f.exercise_id === sets[0]?.exercise_id
                                                                    );
                                                                    if (!feedback) return null;
                                                                    return (
                                                                        <div className="mt-2 p-3 rounded-xl bg-amber-50/50 dark:bg-amber-500/10 border border-amber-100/50 dark:border-amber-500/20 text-xs flex items-start gap-2">
                                                                            <span className="material-symbols-rounded text-sm text-amber-500 mt-0.5" aria-hidden="true">comment</span>
                                                                            <div className="flex-1">
                                                                                <span className="font-bold text-amber-600 dark:text-amber-400 block mb-0.5">Feedback do Exercício:</span>
                                                                                <p className="text-slate-600 dark:text-slate-300 italic">"{feedback.feedback_text}"</p>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })()}
                                                            </div>
                                                        );
                                                    });
                                                })()}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </MainLayout>
    );
};

export default History;
