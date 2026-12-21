import React, { useEffect, useState } from 'react';
import MainLayout from '../../components/Layout/MainLayout';
import { useAuth } from '../../contexts/AuthContext';
import { supabase } from '../../lib/supabaseClient';
import { Link, useNavigate } from 'react-router-dom';
import ThemeToggle from '../../components/ThemeToggle';
import PWAInstallPrompt from '../../components/shared/PWAInstallPrompt';
import { formatToWhatsappUrl } from '../../utils/phoneUtils';
import { getFirstName } from '../../utils/textUtils';
import { getOptimizedImageUrl } from '../../utils/imageUtils';
import { useStaleWorkoutDetector } from '../../utils/useStaleWorkoutDetector';
import { cacheStudentDashboard, getCachedStudentDashboard } from '../../utils/offlineCacheService';
import { notifyNetworkSuccess, notifyNetworkError } from '../../utils/useOnlineStatus';
import OfflineSyncStatus from '../../components/shared/OfflineSyncStatus';
import ConfirmDialog from '../../components/shared/ConfirmDialog';
import { getActiveWorkout, removeActiveWorkout } from '../../utils/activeWorkoutStorage';
import { NotificationBell } from '../../components/student/NotificationBell';
import { ProfileCompletionBanner } from '../../components/student/ProfileCompletionBanner';
import { checkProfileCompleteness } from '../../utils/workoutHabitAnalyzer';
import { runStudentSmartNotificationCheck } from '../../utils/smartNotificationDispatcher';
import toast from 'react-hot-toast';
import { useStudentDemo } from '../../components/student/StudentDemoContext';
import { STUDENT_DEMO_ROUTINE } from '../../utils/studentDemoFixtures';
import { formatDateBR, formatTimeBR } from '../../utils/dateTime';

const StudentDashboard: React.FC = () => {
    const isDemo = useStudentDemo();
    const { user, expiresAt } = useAuth();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(!isDemo);
    const [profile, setProfile] = useState<any>(isDemo ? { full_name: 'Aluno Demonstração', status: 'active' } : null);
    const [coach, setCoach] = useState<any>(isDemo ? { full_name: 'Gustavo' } : null);
    const [routine, setRoutine] = useState<any>(isDemo ? { routine_id: STUDENT_DEMO_ROUTINE.id, routines: STUDENT_DEMO_ROUTINE } : null);
    const [studentData, setStudentData] = useState<any>(isDemo ? { weight: 70, height: 175, birth_date: '1995-01-01' } : null);
    const [workoutCount, setWorkoutCount] = useState(0);
    const [gamification, setGamification] = useState({ streak: 0, level: 1, current_xp: 0, next_level_xp: 1000 });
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
            fetchStudentData();
            const saved = getActiveWorkout(user.id);
            setActiveWorkout(saved);
            runStudentSmartNotificationCheck(user.id).catch(err => {
                console.warn('[Dashboard] Checagem de notificações em background:', err);
            });
        }
    }, [user?.id]);

    const handleConfirmDiscard = () => {
        if (isDemo) return;
        removeActiveWorkout(user?.id);
        setActiveWorkout(null);
        setIsDiscardModalOpen(false);
        toast.success('Treino descartado com sucesso.');
    };

    const fetchStudentData = async () => {
        if (isDemo) return;
        if (!user?.id) return;
        try {
            // 0. Hidrata imediatamente do cache local se existir (Zero Loading Screen!)
            const cached = getCachedStudentDashboard(user.id);
            if (cached?.data) {
                setProfile(cached.data.profile);
                setCoach(cached.data.coach);
                setStudentData(cached.data.studentData);
                setRoutine(cached.data.routine);
                setWorkoutCount(cached.data.workoutCount || 0);
                if (cached.data.gamification) {
                    setGamification(cached.data.gamification);
                }
                setLoading(false);
            } else if (!profile) {
                setLoading(true);
            }

            // 1. Fetch Profile
            const { data: profileData, error: pErr } = await supabase
                .from('profiles')
                .select('*')
                .eq('id', user!.id)
                .single();
            if (pErr) throw pErr;
            setProfile(profileData);

            // 2. Fetch Student Data (Coach & Expiration)
            const { data: sData, error: sErr } = await supabase
                .from('students_data')
                .select('*')
                .eq('id', user!.id)
                .single();
            if (sErr && sErr.code !== 'PGRST116') throw sErr;
            setStudentData(sData);

            // Fetch Coach Info if exists
            let coachData = null;
            if (sData?.coach_id) {
                const { data: cData } = await supabase
                    .from('profiles')
                    .select('full_name, avatar_url, phone')
                    .eq('id', sData.coach_id)
                    .single();
                coachData = cData;
                setCoach(cData);
            }

            // PENDING CHECK
            if (profileData?.status === 'pending') {
                setLoading(false);
                return;
            }

            // Fetch Active Routine
            const { data: assignment } = await supabase
                .from('student_assignments')
                .select('routine_id, routines(name, duration_weeks)')
                .eq('student_id', user!.id)
                .eq('is_active', true)
                .single();
            setRoutine(assignment);

            // Fetch Workout Count & Logs for Gamification
            const { data: logs, count } = await supabase
                .from('workout_logs')
                .select('finished_at', { count: 'exact', head: false })
                .eq('student_id', user!.id)
                .not('finished_at', 'is', null)
                .order('finished_at', { ascending: false });

            const currentWorkoutCount = count || 0;
            setWorkoutCount(currentWorkoutCount);

            let calculatedGamification = { streak: 0, level: 1, current_xp: 0, next_level_xp: 1000 };

            if (logs) {
                const totalWorkouts = currentWorkoutCount;
                const current_xp = totalWorkouts * 100;
                const level = Math.floor(current_xp / 1000) + 1;
                const next_level_xp = level * 1000;

                let streak = 0;
                if (logs.length > 0) {
                    const uniqueDates = [...new Set(logs.map(log => new Date(log.finished_at).toDateString()))];

                    if (uniqueDates.length > 0) {
                        const today = new Date().toDateString();
                        const yesterday = new Date(Date.now() - 86400000).toDateString();
                        const lastWorkoutDate = uniqueDates[0];

                        if (lastWorkoutDate === today || lastWorkoutDate === yesterday) {
                            streak = 1;
                            for (let i = 1; i < uniqueDates.length; i++) {
                                const prevDate = new Date(uniqueDates[i]);
                                const currDate = new Date(uniqueDates[i - 1]);
                                const diffTime = Math.abs(currDate.getTime() - prevDate.getTime());
                                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                                if (diffDays === 1) {
                                    streak++;
                                } else {
                                    break;
                                }
                            }
                        }
                    }
                }

                calculatedGamification = {
                    streak,
                    level,
                    current_xp,
                    next_level_xp
                };
                setGamification(calculatedGamification);
            }

            // Gravar dados com sucesso no cache local (TTL de 8 dias)
            cacheStudentDashboard(user!.id, {
                profile: profileData,
                coach: coachData,
                studentData: sData,
                routine: assignment,
                workoutCount: currentWorkoutCount,
                gamification: calculatedGamification
            });
            notifyNetworkSuccess();

        } catch (error) {
            notifyNetworkError();
            console.warn('[Dashboard] Falha na busca online, verificando cache local:', error);
            const cached = getCachedStudentDashboard(user!.id);
            if (cached?.data) {
                setProfile(cached.data.profile);
                setCoach(cached.data.coach);
                setStudentData(cached.data.studentData);
                setRoutine(cached.data.routine);
                setWorkoutCount(cached.data.workoutCount || 0);
                if (cached.data.gamification) {
                    setGamification(cached.data.gamification);
                }
            } else {
                console.error('Nenhum dado em cache disponível:', error);
            }
        } finally {
            setLoading(false);
        }
    };

    const calculateDaysRemaining = () => {
        if (!expiresAt) return null;
        const expires = new Date(expiresAt);
        const now = new Date();
        const diffTime = expires.getTime() - now.getTime();
        return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    };

    const daysRemaining = calculateDaysRemaining();
    const isExpired = daysRemaining !== null && daysRemaining < 0; // Blocks after 24h grace period
    const profileCompleteness = React.useMemo(() => {
        return checkProfileCompleteness(profile, studentData);
    }, [profile, studentData]);

    if (loading) return (
        <MainLayout>
            <div className="flex items-center justify-center h-[80vh]" role="status" aria-live="polite">
                <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin"></div>
                <span className="sr-only">Carregando painel do aluno...</span>
            </div>
        </MainLayout>
    );

    // PENDING SCREEN
    if (profile?.status === 'pending') {
        return (
            <MainLayout>
                <div className="flex flex-col items-center justify-center min-h-[80vh] px-6 text-center space-y-6">
                    <div className="w-24 h-24 bg-amber-100 dark:bg-amber-900/30 rounded-full flex items-center justify-center animate-pulse">
                        <span className="material-symbols-rounded text-5xl text-amber-500">hourglass_top</span>
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">Aguardando Aprovação</h1>
                        <p className="text-slate-500 dark:text-slate-400">
                            Seu cadastro foi realizado com sucesso! Aguarde o coach <strong>{getFirstName(coach?.full_name, 'seu treinador')}</strong> ativar sua conta.
                        </p>
                    </div>

                    {coach?.phone && formatToWhatsappUrl(coach.phone) && (
                        <a
                            href={formatToWhatsappUrl(coach.phone)!}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Falar com coach ${getFirstName(coach?.full_name, '')} no WhatsApp`}
                            className="flex items-center gap-2 px-6 py-3 min-h-[44px] bg-whatsapp text-white font-bold rounded-xl shadow-lg shadow-whatsapp/20 hover:shadow-xl hover:bg-whatsapp-dark transition-all transform active:scale-95 whitespace-nowrap"
                        >
                            <span className="material-symbols-rounded" aria-hidden="true">chat</span>
                            Falar com Coach
                        </a>
                    )}
                </div>
            </MainLayout>
        );
    }

    // EXPIRED SCREEN
    if (isExpired) {
        return (
            <MainLayout>
                <div className="flex flex-col items-center justify-center min-h-[80vh] px-6 text-center space-y-6">
                    <div className="w-24 h-24 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center">
                        <span className="material-symbols-rounded text-5xl text-red-500" aria-hidden="true">event_busy</span>
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">Acesso Vencido</h1>
                        <p className="text-slate-500 dark:text-slate-400">
                            Sua consultoria encerrou em <strong>{formatDateBR(studentData.consultancy_expires_at)}</strong>.
                            <br />Entre em contato com <strong>{getFirstName(coach?.full_name, 'seu coach')}</strong> para renovar.
                        </p>
                    </div>

                    {coach?.phone && formatToWhatsappUrl(coach.phone) && (
                        <a
                            href={formatToWhatsappUrl(coach.phone)!}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Renovar acesso via WhatsApp com ${getFirstName(coach?.full_name, 'coach')}`}
                            className="flex items-center gap-2 px-6 py-3 min-h-[44px] bg-whatsapp text-white font-bold rounded-xl shadow-lg shadow-whatsapp/20 hover:shadow-xl hover:bg-whatsapp-dark transition-all transform active:scale-95 whitespace-nowrap"
                        >
                            <span className="material-symbols-rounded" aria-hidden="true">chat</span>
                            Renovar Agora
                        </a>
                    )}
                </div>
            </MainLayout>
        );
    }

    const formattedExpirationDate = expiresAt
        ? formatDateBR(expiresAt)
        : null;

    // ACTIVE DASHBOARD
    return (
        <MainLayout>
            {/* Rich Header */}
            <header className="bg-white dark:bg-slate-800 rounded-b-[2.5rem] px-6 pt-[max(3rem,calc(1rem+env(safe-area-inset-top,0px)))] pb-8 shadow-sm relative z-10 transition-colors duration-300">
                <div className="flex items-center justify-between mb-6">
                    <div className="flex items-center gap-3">
                        <div className="relative">
                            {profile?.avatar_url ? (
                                <img
                                    src={getOptimizedImageUrl(profile.avatar_url, 120, 120)}
                                    alt={`Foto de perfil de ${profile?.full_name || 'Aluno'}`}
                                    loading="lazy"
                                    className="w-14 h-14 rounded-2xl object-cover border-2 border-white dark:border-slate-700 shadow-sm"
                                />
                            ) : (
                                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-700 dark:to-slate-800 flex items-center justify-center text-slate-400 font-bold border-2 border-white dark:border-slate-700 shadow-sm">
                                    <span className="text-xl">{profile?.full_name?.charAt(0)}</span>
                                </div>
                            )}
                            <span className="absolute -bottom-1 -right-1 w-5 h-5 bg-green-500 border-2 border-white dark:border-slate-800 rounded-full"></span>
                        </div>
                        <div>
                            <p className="text-slate-600 dark:text-slate-400 text-xs font-bold uppercase tracking-wider mb-0.5">Bem-vindo(a)</p>
                            <h1 className="text-xl font-bold text-slate-900 dark:text-white font-display leading-tight">
                                {profile?.full_name?.split(' ')[0]}
                            </h1>
                        </div>
                    </div>
                    <div className="flex items-center gap-3">
                        {/* Streak Badge - Only show if > 0 */}
                        {gamification.streak > 0 && (
                            <div className="flex items-center gap-1 bg-orange-100 dark:bg-orange-900/30 px-3 py-1.5 rounded-full border border-orange-200 dark:border-orange-800/50 animate-fade-in">
                                <span className="material-symbols-rounded text-orange-500 text-lg" aria-hidden="true">local_fire_department</span>
                                <span className="text-xs font-bold text-orange-600 dark:text-orange-400 tabular-nums">{gamification.streak} dias</span>
                            </div>
                        )}
                        <ThemeToggle />
                        <NotificationBell userId={isDemo ? undefined : user?.id} />
                    </div>
                </div>

                {/* Gamification XP & Expiration Status Overview */}
                <div className="bg-slate-50 dark:bg-slate-700/30 rounded-2xl p-4 border border-slate-100 dark:border-slate-700/50 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                            <div className="w-11 h-11 rounded-2xl bg-primary/10 dark:bg-primary/20 flex items-center justify-center shrink-0">
                                <span className="material-symbols-rounded text-primary text-2xl" aria-hidden="true">military_tech</span>
                            </div>
                            <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-2 mb-1">
                                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate tabular-nums">
                                        Nível {gamification.level} • {gamification.current_xp} XP
                                    </p>
                                    <span className="text-[11px] font-bold text-primary whitespace-nowrap tabular-nums">
                                        {gamification.current_xp % 1000}/1000 XP
                                    </span>
                                </div>
                                <div className="h-2 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden relative">
                                    <div
                                        className="h-full bg-gradient-to-r from-primary to-blue-500 rounded-full transition-all duration-1000"
                                        style={{ width: `${(gamification.current_xp % 1000) / 10}%` }}
                                    ></div>
                                </div>
                            </div>
                        </div>

                        {daysRemaining !== null && (
                            <div className="text-right shrink-0 pl-2 border-l border-slate-200 dark:border-slate-700">
                                <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium tabular-nums">
                                    Expira em{formattedExpirationDate ? `: ${formattedExpirationDate}` : ''}
                                </p>
                                <p className={`text-sm font-bold tabular-nums ${daysRemaining < 7 ? 'text-red-500' : 'text-primary'}`}>
                                    {daysRemaining} dias
                                </p>
                            </div>
                        )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        Cada treino concluído soma 100 XP. A cada 1.000 XP (10 treinos), você sobe de nível!
                    </p>
                </div>
            </header>

            <div className="px-6 -mt-4 space-y-4 pb-8 relative z-20">
                {!isDemo && <PWAInstallPrompt />}
                {!isDemo && <OfflineSyncStatus />}
                {!isDemo && <ProfileCompletionBanner completeness={profileCompleteness} />}
                {/* Active Workout Banner */}
                {activeWorkout && (
                    <div className="bg-slate-900 dark:bg-slate-800 rounded-3xl p-5 shadow-xl border border-white/5 animate-slide-up">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-sky-500/20 flex items-center justify-center text-sky-500 relative overflow-hidden">
                                <div className="absolute inset-0 bg-sky-500/10 animate-pulse pointer-events-none"></div>
                                <span className="material-symbols-rounded text-2xl relative z-10" aria-hidden="true">timer</span>
                            </div>
                            <div className="flex-1">
                                <h4 className="text-white font-bold">Treino em andamento!</h4>
                                <p className="text-slate-400 text-xs">Você tem um treino iniciado {formatTimeBR(activeWorkout.startTime)}.</p>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3 mt-4">
                            <button
                                type="button"
                                onClick={() => setIsDiscardModalOpen(true)}
                                aria-label="Descartar treino em andamento"
                                className="min-h-[44px] py-2.5 rounded-xl text-slate-400 font-bold text-sm bg-slate-800 hover:bg-slate-700 transition-colors border border-white/5 flex items-center justify-center whitespace-nowrap"
                            >
                                Descartar
                            </button>
                            <button
                                type="button"
                                onClick={() => navigate(`/student/workout/${activeWorkout.workoutId}`)}
                                aria-label="Continuar treino em andamento"
                                className="min-h-[44px] py-2.5 rounded-xl bg-primary text-white font-bold text-sm shadow-lg shadow-primary/20 active:scale-[0.98] transition-all flex items-center justify-center whitespace-nowrap"
                            >
                                Continuar
                            </button>
                        </div>
                    </div>
                )}

                {/* Hero Carousel (Swipeable Area) */}
                <section className="overflow-x-auto snap-x snap-mandatory flex gap-4 pb-4 no-scrollbar">
                    {/* Card 1: Active Workout */}
                    <div className="snap-center shrink-0 w-full relative">
                        {routine ? (
                            <Link
                                data-tutorial-target="0"
                                to="/student/selection"
                                aria-label={`Ver treinos da rotina ${routine.routines.name}`}
                                className="bg-gradient-to-br from-primary to-primary-dark rounded-[2rem] p-6 text-white shadow-xl shadow-primary/20 relative overflow-hidden h-48 flex flex-col justify-between group cursor-pointer transition-transform active:scale-[0.98] block"
                            >
                                <div className="absolute top-0 right-0 w-40 h-40 bg-white/10 rounded-full -translate-y-1/2 translate-x-1/2 blur-3xl group-hover:bg-white/20 transition-colors"></div>
                                <div className="absolute bottom-0 left-0 w-32 h-32 bg-black/10 rounded-full translate-y-1/2 -translate-x-1/2 blur-2xl"></div>

                                <div className="relative z-10 flex justify-between items-start">
                                    <div>
                                        <div className="flex items-center gap-2 mb-2">
                                            <span className="px-2 py-0.5 bg-white/20 backdrop-blur-md rounded-lg text-[10px] font-bold uppercase tracking-wide border border-white/10">Treino Atual</span>
                                            <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-100 backdrop-blur-md rounded-lg text-[10px] font-bold uppercase tracking-wide border border-emerald-400/20">Ativo</span>
                                        </div>
                                        <h2 className="text-2xl font-bold font-display leading-tight">{routine.routines.name}</h2>
                                    </div>
                                    <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-full flex items-center justify-center border border-white/10">
                                        <span className="material-symbols-rounded font-bold arrow-forward" aria-hidden="true">arrow_forward</span>
                                    </div>
                                </div>
                                <div className="relative z-10">
                                    <p className="text-blue-100 text-sm">Toque para ver seus treinos</p>
                                </div>
                            </Link>
                        ) : (
                            <div className="bg-white dark:bg-slate-800 rounded-[2rem] p-6 text-center border-2 border-dashed border-slate-200 dark:border-slate-700 h-48 flex flex-col items-center justify-center gap-3">
                                <div className="w-12 h-12 rounded-full bg-slate-50 dark:bg-slate-700 flex items-center justify-center text-slate-300">
                                    <span className="material-symbols-rounded text-2xl">fitness_center</span>
                                </div>
                                <div>
                                    <p className="text-slate-900 dark:text-white font-bold">Sem treino ativo</p>
                                    <p className="text-slate-500 dark:text-slate-400 text-sm">Aguarde seu coach atribuir uma rotina.</p>
                                </div>
                            </div>
                        )}
                    </div>
                </section>

                {/* Quick Actions Grid */}
                <div>
                    <div className="flex items-center justify-between mb-4 px-1">
                        <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">Acesso Rápido</h3>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                        <Link to="/student/history" className="bg-gradient-to-br from-emerald-50/80 to-white dark:from-emerald-900/20 dark:to-slate-800 p-5 rounded-2xl shadow-sm border border-emerald-100/50 dark:border-emerald-700/30 active:scale-[0.98] transition-all duration-200 ease-out hover:shadow-emerald-100/50 dark:hover:shadow-none group relative overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                            <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-100/20 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2" aria-hidden="true"></div>
                            <div className="w-12 h-12 bg-white dark:bg-emerald-900/40 rounded-2xl flex items-center justify-center text-emerald-500 dark:text-emerald-400 mb-4 group-hover:scale-110 transition-transform duration-200 ease-out shadow-sm relative z-10">
                                <span className="material-symbols-rounded text-2xl" aria-hidden="true">history</span>
                            </div>
                            <span className="font-bold text-lg text-slate-900 dark:text-white block mb-0.5 relative z-10">Histórico</span>
                            <span className="text-xs text-slate-600 dark:text-slate-300 font-medium relative z-10 tabular-nums">{workoutCount} treinos feitos</span>
                        </Link>

                        <Link to="/student/evolution" className="bg-gradient-to-br from-purple-50/80 to-white dark:from-purple-900/20 dark:to-slate-800 p-5 rounded-2xl shadow-sm border border-purple-100/50 dark:border-purple-700/30 active:scale-[0.98] transition-all duration-200 ease-out hover:shadow-purple-100/50 dark:hover:shadow-none group relative overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                            <div className="absolute top-0 right-0 w-24 h-24 bg-purple-100/20 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2" aria-hidden="true"></div>
                            <div className="w-12 h-12 bg-white dark:bg-purple-900/40 rounded-2xl flex items-center justify-center text-purple-500 dark:text-purple-400 mb-4 group-hover:scale-110 transition-transform duration-200 ease-out shadow-sm relative z-10">
                                <span className="material-symbols-rounded text-2xl" aria-hidden="true">analytics</span>
                            </div>
                            <span className="font-bold text-lg text-slate-900 dark:text-white block mb-0.5 relative z-10">Evolução</span>
                            <span className="text-xs text-slate-600 dark:text-slate-300 font-medium relative z-10">Seus recordes</span>
                        </Link>

                        {/* Card: Falar com Coach */}
                        {coach?.phone && formatToWhatsappUrl(coach.phone) && (
                            <a
                                href={formatToWhatsappUrl(coach.phone, `Olá ${getFirstName(coach.full_name, 'Gustavo')}! Você poderia me ajudar?`)!}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Conversar com coach ${getFirstName(coach.full_name, '')} no WhatsApp`}
                                className="bg-gradient-to-br from-whatsapp/10 to-white dark:from-whatsapp/20 dark:to-slate-800 p-5 rounded-2xl shadow-sm border border-whatsapp/20 dark:border-whatsapp/30 active:scale-[0.98] transition-all hover:shadow-whatsapp/10 dark:hover:shadow-none group relative overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-whatsapp"
                            >
                                <div className="absolute top-0 right-0 w-24 h-24 bg-whatsapp/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2" aria-hidden="true"></div>
                                <div className="w-12 h-12 bg-white dark:bg-whatsapp/20 rounded-2xl flex items-center justify-center text-whatsapp mb-4 group-hover:scale-110 transition-transform shadow-sm relative z-10">
                                    <svg className="w-6 h-6 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.414 0 .018 5.393 0 12.029c0 2.119.554 4.188 1.604 6.04L0 24l6.097-1.6c1.789.976 3.805 1.491 5.948 1.493h.005c6.634 0 12.032-5.396 12.036-12.033a11.83 11.83 0 00-3.479-8.502z" />
                                    </svg>
                                </div>
                                <span className="font-bold text-lg text-slate-900 dark:text-white block mb-0.5 relative z-10">Falar com Coach</span>
                                <span className="text-xs text-slate-600 dark:text-slate-300 font-medium relative z-10">{getFirstName(coach.full_name, 'WhatsApp')}</span>
                            </a>
                        )}
                    </div>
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

export default StudentDashboard;
