import React, { useEffect, useState } from 'react';
import MainLayout from '../../components/Layout/MainLayout';

import { useAuth } from '../../contexts/AuthContext';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { supabase } from '../../lib/supabaseClient';
import toast from 'react-hot-toast';
import EvolutionGallery from '../../components/student/EvolutionGallery';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import InstallTutorial from '../../components/shared/InstallTutorial';
import ConfirmDialog from '../../components/shared/ConfirmDialog';
import ToggleSwitch from '../../components/shared/ToggleSwitch';
import { buildFocusModeUpdate } from '../../utils/userPreferences';
import { formatToWhatsappUrl } from '../../utils/phoneUtils';
import { getFirstName } from '../../utils/textUtils';
import { getOptimizedImageUrl } from '../../utils/imageUtils';
import { formatDateBR } from '../../utils/dateTime';
import { studentTutorialUrl } from '../../utils/studentTutorial';
import {
    ACTIVITY_LEVEL_OPTIONS,
    calculateAgeFromBirthDate,
    calculateMetabolicProfile,
    sanitizeHeightCm,
    sanitizeWeightKg
} from '../../utils/metabolicCalculator';

const StudentProfile: React.FC = () => {
    const { user, signOut, preferences, updatePreferences } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [profile, setProfile] = useState<any>(null);
    const [studentData, setStudentData] = useState<any>(null);
    const [uploading, setUploading] = useState(false);
    const fileInputRef = React.useRef<HTMLInputElement>(null);

    // Form Stats
    const [weight, setWeight] = useState('');
    const [height, setHeight] = useState('');
    const [age, setAge] = useState('');
    const [birthDate, setBirthDate] = useState('');
    const [gender, setGender] = useState('male');
    const [activityLevel, setActivityLevel] = useState<string>('light');
    const [weeklyWorkoutFreq, setWeeklyWorkoutFreq] = useState<number | null>(null);
    const [goal, setGoal] = useState('');
    const [coachProfile, setCoachProfile] = useState<any>(null);
    const [weightHistory, setWeightHistory] = useState<any[]>([]);
    const [isEditing, setIsEditing] = useState(() => Boolean((location.state as any)?.autoEdit));

    useEffect(() => {
        if (!loading && (location.state as { tutorialReturn?: boolean } | null)?.tutorialReturn) {
            document.querySelector<HTMLAnchorElement>('[data-testid="student-tutorial-start"]')?.focus();
        }
    }, [loading, location.state]);

    useEffect(() => {
        if (user?.id) {
            fetchProfile();
            fetchWeightHistory();
        }
    }, [user?.id]);

    const fetchWeightHistory = async () => {
        try {
            const { data, error } = await supabase
                .from('weight_history')
                .select('*')
                .eq('student_id', user!.id)
                .order('recorded_at', { ascending: true });

            if (error) throw error;
            setWeightHistory(data || []);
        } catch (error) {
            console.error('Error fetching weight history:', error);
        }
    };

    const fetchProfile = async () => {
        try {
            setLoading(true);
            // 1. Fetch Profile (Name, Avatar, Preferences)
            const { data: pData, error: pError } = await supabase
                .from('profiles')
                .select('*')
                .eq('id', user!.id)
                .single();
            if (pError) throw pError;
            setProfile(pData);

            // 2. Fetch Student Data (Height, Weight, DOB)
            const { data: sData, error: sError } = await supabase
                .from('students_data')
                .select('*')
                .eq('id', user!.id)
                .single();

            if (sError && sError.code !== 'PGRST116') {
                console.error(sError);
            }

            // 3. Fetch Active Routine Workouts Count for Frequency Fallback
            let inferredFreq: number | null = null;
            const { data: activeAssign } = await supabase
                .from('student_assignments')
                .select('routine_id')
                .eq('student_id', user!.id)
                .eq('is_active', true)
                .maybeSingle();

            if (activeAssign?.routine_id) {
                const { count } = await supabase
                    .from('workouts')
                    .select('id', { count: 'exact', head: true })
                    .eq('routine_id', activeAssign.routine_id);
                if (typeof count === 'number' && count > 0) {
                    inferredFreq = count;
                    setWeeklyWorkoutFreq(count);
                }
            }

            const prefActivity = (pData?.preferences as any)?.activity_level || (sData as any)?.activity_level;
            if (prefActivity) {
                setActivityLevel(prefActivity);
            } else if (inferredFreq) {
                if (inferredFreq <= 2) setActivityLevel('light');
                else if (inferredFreq <= 4) setActivityLevel('moderate');
                else setActivityLevel('active');
            }

            if (sData) {
                setStudentData(sData);
                const cleanW = sanitizeWeightKg(sData.weight_kg);
                const cleanH = sanitizeHeightCm(sData.height_cm);
                setWeight(cleanW !== null ? cleanW.toString() : (sData.weight_kg?.toString() || ''));
                setHeight(cleanH !== null ? cleanH.toString() : (sData.height_cm?.toString() || ''));
                setGender(sData.gender || 'male');
                setBirthDate(sData.birth_date || '');
                setGoal(sData.goal || '');

                if (sData.coach_id) {
                    const { data: cData } = await supabase
                        .from('profiles')
                        .select('full_name, phone')
                        .eq('id', sData.coach_id)
                        .single();
                    setCoachProfile(cData);
                }

                if (sData.birth_date) {
                    const calculatedAge = calculateAgeFromBirthDate(sData.birth_date);
                    setAge(calculatedAge.toString());
                } else {
                    setAge('');
                }
            }

        } catch (error) {
            console.error('Error loading profile:', error);
            toast.error('Erro ao carregar perfil.');
        } finally {
            setLoading(false);
        }
    };

    const handleSave = async () => {
        try {
            setSaving(true);
            const sanitizedWeight = weight ? sanitizeWeightKg(weight) : null;
            const sanitizedHeight = height ? sanitizeHeightCm(height) : null;

            if (weight && sanitizedWeight === null) {
                toast.error('Informe um peso válido entre 25 kg e 250 kg.');
                setSaving(false);
                return;
            }

            if (height && sanitizedHeight === null) {
                toast.error('Informe uma altura válida entre 100 cm e 250 cm.');
                setSaving(false);
                return;
            }

            // Update 'students_data'
            const updates: Record<string, any> = {
                id: user!.id,
                weight_kg: sanitizedWeight,
                height_cm: sanitizedHeight,
                gender: gender,
                birth_date: birthDate || null,
                goal: goal,
                updated_at: new Date().toISOString()
            };

            const { error } = await supabase
                .from('students_data')
                .upsert(updates);

            if (error) throw error;

            // Persist activity_level in profiles.preferences
            await updatePreferences({ activity_level: activityLevel });

            // Save to weight history if weight changed
            if (sanitizedWeight && (!studentData || studentData.weight_kg !== sanitizedWeight)) {
                await supabase.from('weight_history').insert({
                    student_id: user!.id,
                    weight_kg: sanitizedWeight
                });
                fetchWeightHistory();
            }

            toast.success('Perfil atualizado com sucesso!');
            setIsEditing(false);
            fetchProfile();

        } catch (error) {
            console.error('Save error:', error);
            toast.error('Erro ao salvar. Verifique se os campos estão corretos.');
        } finally {
            setSaving(false);
        }
    };

    const metabolic = calculateMetabolicProfile({
        weightKg: weight,
        heightCm: height,
        birthDate: birthDate || null,
        age: age || null,
        gender,
        activityLevel,
        weeklyFrequency: weeklyWorkoutFreq
    });

    const tmb = metabolic.tmb;
    const maintenance = metabolic.maintenance;

    const getWhatsappUrl = () => {
        if (!coachProfile?.phone) return '#';
        const coachName = getFirstName(coachProfile.full_name, 'Gustavo');
        const message = `Olá ${coachName}! Você poderia me ajudar?`;
        return formatToWhatsappUrl(coachProfile.phone, message) || '#';
    };

    const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        try {
            setUploading(true);
            const file = event.target.files?.[0];
            if (!file) return;

            // Upload to Supabase Storage
            const fileExt = file.name.split('.').pop();
            const fileName = `${user!.id}/${Date.now()}.${fileExt}`;
            const filePath = `${fileName}`;

            const { error: uploadError } = await supabase.storage
                .from('avatars')
                .upload(filePath, file);

            if (uploadError) throw uploadError;

            // Get Public URL
            const { data: { publicUrl } } = supabase.storage
                .from('avatars')
                .getPublicUrl(filePath);

            // Update Profile
            const { error: updateError } = await supabase
                .from('profiles')
                .update({ avatar_url: publicUrl })
                .eq('id', user!.id);

            if (updateError) throw updateError;

            setProfile({ ...profile, avatar_url: publicUrl });
            toast.success('Foto de perfil atualizada!');
        } catch (error) {
            console.error('Error uploading avatar:', error);
            toast.error('Erro ao enviar foto.');
        } finally {
            setUploading(false);
        }
    };

    const [isSignOutModalOpen, setIsSignOutModalOpen] = useState(false);
    const [isSigningOut, setIsSigningOut] = useState(false);

    const handleConfirmSignOut = async () => {
        setIsSigningOut(true);
        try {
            await signOut();
            navigate('/login');
        } catch (error) {
            console.error('Erro ao sair:', error);
            toast.error('Erro ao encerrar sessão.');
        } finally {
            setIsSigningOut(false);
            setIsSignOutModalOpen(false);
        }
    };

    if (loading) return (
        <MainLayout>
            <div className="flex items-center justify-center h-[80vh]" role="status" aria-live="polite">
                <div className="w-10 h-10 rounded-full border-2 border-primary border-t-transparent animate-spin"></div>
                <span className="sr-only">Carregando perfil do aluno...</span>
            </div>
        </MainLayout>
    );

    return (
        <MainLayout>
            {/* Clean Header */}
            <header className="bg-white dark:bg-slate-800 pt-[max(3rem,calc(1rem+env(safe-area-inset-top,0px)))] pb-6 px-6 border-b border-slate-100 dark:border-slate-700">
                <div className="flex items-center justify-between mb-8">
                    <div className="flex flex-col">
                        <h1 className="font-display text-2xl font-black text-slate-900 dark:text-white leading-tight">Perfil</h1>
                        <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-[0.2em] mt-1">Sua Conta e Progresso</p>
                    </div>
                    <div className="flex items-center gap-2">
                        {isEditing ? (
                            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-700/50 p-1 rounded-2xl">
                                <button
                                    type="button"
                                    onClick={() => setIsEditing(false)}
                                    aria-label="Cancelar edição do perfil"
                                    className="min-h-[44px] px-4 py-2 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-white dark:hover:bg-slate-600 rounded-xl transition-all flex items-center justify-center cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={saving}
                                    aria-label="Salvar alterações do perfil"
                                    className="min-h-[44px] px-6 py-2 bg-primary text-white font-bold text-xs hover:bg-primary-dark rounded-xl transition-all shadow-lg shadow-primary/20 active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                                >
                                    {saving ? (
                                        <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" aria-hidden="true"></div>
                                    ) : (
                                        <span className="material-symbols-rounded text-base" aria-hidden="true">check</span>
                                    )}
                                    Salvar
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setIsEditing(true)}
                                aria-label="Editar informações do perfil"
                                className="w-12 h-12 min-w-[44px] min-h-[44px] flex items-center justify-center bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-2xl border border-slate-100 dark:border-slate-600 shadow-soft hover:border-primary hover:text-primary transition-all active:scale-95 group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                                <span className="material-symbols-rounded text-2xl group-hover:rotate-12 transition-transform" aria-hidden="true">edit_note</span>
                            </button>
                        )}
                    </div>
                </div>

                <div className="flex flex-col items-center">
                    <input
                        type="file"
                        ref={fileInputRef}
                        className="hidden"
                        accept="image/*"
                        onChange={handleAvatarUpload}
                        disabled={uploading}
                    />
                    <div className="relative group mb-4">
                        <div
                            role="button"
                            tabIndex={0}
                            aria-label="Alterar foto de perfil"
                            className="w-24 h-24 rounded-2xl bg-slate-100 dark:bg-slate-700 overflow-hidden border-2 border-slate-200 dark:border-slate-600 shadow-soft flex items-center justify-center cursor-pointer focus:outline-none focus:ring-4 focus:ring-primary"
                            onClick={() => fileInputRef.current?.click()}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    fileInputRef.current?.click();
                                }
                            }}
                        >
                            {uploading ? (
                                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
                            ) : profile?.avatar_url ? (
                                <img
                                    src={getOptimizedImageUrl(profile.avatar_url, 200, 200)}
                                    alt={`Foto de perfil de ${profile?.full_name || 'Aluno'}`}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                <span className="material-symbols-rounded text-4xl text-slate-400" aria-hidden="true">person</span>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={uploading}
                            aria-label="Alterar foto de perfil"
                            className="absolute -bottom-1 -right-1 w-11 h-11 min-w-[44px] min-h-[44px] flex items-center justify-center bg-primary text-white rounded-xl shadow-soft hover:bg-primary-dark transition-colors disabled:opacity-50"
                        >
                            <span className="material-symbols-rounded text-lg" aria-hidden="true">photo_camera</span>
                        </button>
                    </div>
                    <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{profile?.full_name || 'Usuário'}</h2>
                    <p className="text-slate-600 dark:text-slate-300 text-sm mt-1">Aluno desde {formatDateBR(profile?.created_at, { month: 'short', year: 'numeric' })}</p>

                    {coachProfile && (
                        <div className="mt-6 w-full max-w-xs">
                            <p className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-widest text-center mb-2">Seu Coach</p>
                            <a
                                href={coachProfile.phone ? getWhatsappUrl() : '#'}
                                target={coachProfile.phone ? "_blank" : undefined}
                                rel="noopener noreferrer"
                                onClick={(e) => {
                                    if (!coachProfile.phone) {
                                        e.preventDefault();
                                        toast.error('Coach não tem WhatsApp cadastrado.');
                                    }
                                }}
                                aria-label={`Conversar com coach ${getFirstName(coachProfile.full_name, '')} no WhatsApp`}
                                className="w-full min-h-[44px] px-5 py-3 bg-whatsapp text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-3 hover:bg-whatsapp-dark transition-all active:scale-95 shadow-lg shadow-whatsapp/20 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-whatsapp"
                            >
                                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.414 0 .018 5.393 0 12.029c0 2.119.554 4.188 1.604 6.04L0 24l6.097-1.6c1.789.976 3.805 1.491 5.948 1.493h.005c6.634 0 12.032-5.396 12.036-12.033a11.83 11.83 0 00-3.479-8.502z" />
                                </svg>
                                Falar com {getFirstName(coachProfile.full_name, 'Coach')}
                            </a>
                        </div>
                    )}
                </div>
            </header>

            <div className="px-5 pt-6 space-y-6">
                {/* Personal Info Grid - Unified & Organized */}
                <section className="animate-slide-up bg-white dark:bg-slate-800 p-6 rounded-[2.5rem] shadow-soft border border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-2 mb-6">
                        <span className="material-symbols-rounded text-primary" aria-hidden="true">person</span>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">Dados Pessoais</h3>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <div className="flex flex-col gap-1.5 p-4 rounded-3xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                            <label htmlFor="profile-birthdate" className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest">Data de Nascimento</label>
                            <input
                                id="profile-birthdate"
                                className="p-0 border-none bg-transparent font-display font-bold text-lg text-slate-900 dark:text-white focus:ring-0 w-full min-h-[44px] tabular-nums"
                                type="date"
                                value={birthDate}
                                onChange={e => {
                                    setBirthDate(e.target.value);
                                    if (e.target.value) {
                                        setAge(calculateAgeFromBirthDate(e.target.value).toString());
                                    }
                                }}
                                readOnly={!isEditing}
                            />
                        </div>

                        <div className="flex flex-col gap-1.5 p-4 rounded-3xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                            <label htmlFor="profile-weight" className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest">Peso (kg)</label>
                            <div className="flex items-baseline gap-1">
                                <input
                                    id="profile-weight"
                                    type="number"
                                    step="0.1"
                                    min="25"
                                    max="250"
                                    placeholder="0.0"
                                    value={weight}
                                    onChange={(e) => setWeight(e.target.value)}
                                    disabled={!isEditing}
                                    className="bg-transparent border-none p-0 text-xl font-black text-slate-900 dark:text-white focus:ring-0 w-20 disabled:opacity-70 min-h-[44px] tabular-nums"
                                />
                                <span className="text-[10px] text-slate-600 dark:text-slate-300 font-bold uppercase">kg</span>
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5 p-4 rounded-3xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                            <label htmlFor="profile-height" className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest">Altura (cm)</label>
                            <div className="flex items-baseline gap-1">
                                <input
                                    id="profile-height"
                                    type="number"
                                    min="100"
                                    max="250"
                                    placeholder="0"
                                    value={height}
                                    onChange={(e) => setHeight(e.target.value)}
                                    disabled={!isEditing}
                                    className="bg-transparent border-none p-0 text-xl font-black text-slate-900 dark:text-white focus:ring-0 w-20 disabled:opacity-70 min-h-[44px] tabular-nums"
                                />
                                <span className="text-[10px] text-slate-600 dark:text-slate-300 font-bold uppercase">cm</span>
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5 p-4 rounded-3xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-700/50">
                            <span className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest">Idade</span>
                            <div className="flex items-baseline gap-1">
                                <span className="text-xl font-black text-slate-900 dark:text-white tabular-nums">{birthDate ? metabolic.resolvedAge : (age || '--')}</span>
                                <span className="text-[10px] text-slate-600 dark:text-slate-300 font-bold uppercase">anos</span>
                            </div>
                        </div>
                    </div>

                    {/* Gender Selection */}
                    <div className="flex flex-col gap-3 mt-6">
                        <span className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-[0.2em] ml-2">Gênero</span>
                        <div className="grid grid-cols-3 gap-2 bg-slate-100/50 dark:bg-slate-900/80 p-1.5 rounded-3xl border border-slate-200 dark:border-slate-800" role="radiogroup" aria-label="Seleção de gênero">
                            {[
                                { id: 'male', label: 'Masc', icon: 'male' },
                                { id: 'female', label: 'Fem', icon: 'female' },
                                { id: 'other', label: 'Outro', icon: 'person' }
                            ].map((g) => (
                                <button
                                    key={g.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={gender === g.id}
                                    aria-label={`Gênero ${g.label}`}
                                    disabled={!isEditing}
                                    onClick={() => isEditing && setGender(g.id)}
                                    className={`py-3 px-2 rounded-2xl flex flex-col items-center gap-1 transition-all min-h-[44px] justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${gender === g.id ? 'bg-white dark:bg-slate-700 text-primary shadow-soft' : 'text-slate-600 dark:text-slate-400 opacity-70'}`}
                                >
                                    <span className="material-symbols-rounded text-xl" aria-hidden="true">{g.icon}</span>
                                    <span className="text-[9px] font-black uppercase tracking-wider">{g.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Physical Activity Level Selection */}
                    <div className="flex flex-col gap-3 mt-6">
                        <label htmlFor="profile-activity-level" className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-[0.2em] ml-2">
                            Nível de Atividade Física
                        </label>
                        <select
                            id="profile-activity-level"
                            value={activityLevel}
                            disabled={!isEditing}
                            onChange={(e) => setActivityLevel(e.target.value)}
                            className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-70"
                        >
                            {ACTIVITY_LEVEL_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>
                                    {opt.label} - Fator {opt.multiplier}x
                                </option>
                            ))}
                        </select>
                    </div>

                    {/* Goal Selection */}
                    <div className="flex flex-col gap-3 mt-6">
                        <span className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-[0.2em] ml-2">Foco Atual</span>
                        {isEditing ? (
                            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Foco e objetivo atual">
                                {[
                                    { id: 'Emagrecimento', label: 'Emagrecimento', icon: 'fitness_center' },
                                    { id: 'Hipertrofia', label: 'Hipertrofia', icon: 'bolt' },
                                    { id: 'Condicionamento', label: 'Condic.', icon: 'monitor_heart' },
                                    { id: 'Performance', label: 'Perform.', icon: 'speed' }
                                ].map((g) => (
                                    <button
                                        key={g.id}
                                        type="button"
                                        role="radio"
                                        aria-checked={goal === g.id}
                                        aria-label={`Objetivo ${g.label}`}
                                        onClick={() => setGoal(g.id)}
                                        className={`p-3 rounded-2xl border-2 flex items-center gap-2 transition-all min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${goal === g.id ? 'border-primary bg-primary/5 text-primary' : 'border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-300'}`}
                                    >
                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${goal === g.id ? 'bg-primary text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
                                            <span className="material-symbols-rounded text-lg" aria-hidden="true">{g.icon}</span>
                                        </div>
                                        <span className="font-bold text-[10px] uppercase tracking-wider">{g.label}</span>
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <div className="bg-gradient-to-br from-primary/10 to-sky-500/10 p-5 rounded-[2rem] border border-primary/20 flex items-center gap-4">
                                <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 flex items-center justify-center text-primary shadow-soft">
                                    <span className="material-symbols-rounded text-3xl" aria-hidden="true">
                                        {goal === 'Emagrecimento' ? 'fitness_center' : goal === 'Hipertrofia' ? 'bolt' : goal === 'Performance' ? 'speed' : 'monitor_heart'}
                                    </span>
                                </div>
                                <div>
                                    <p className="text-[10px] font-black text-primary uppercase tracking-[0.2em]">Objetivo Ativo</p>
                                    <p className="text-xl font-black text-slate-900 dark:text-white leading-tight">
                                        {goal || 'Não Definido'}
                                    </p>
                                </div>
                            </div>
                        )}
                    </div>
                </section>

                {/* Metabolic Rate Section */}
                {tmb > 0 && (
                    <section className="bg-gradient-to-br from-orange-500 to-rose-600 p-6 rounded-[2.5rem] text-white shadow-xl shadow-orange-500/20 relative overflow-hidden animate-slide-up">
                        <div className="absolute top-0 right-0 p-8 opacity-10">
                            <span className="material-symbols-rounded text-8xl" aria-hidden="true">local_fire_department</span>
                        </div>
                        <div className="relative z-10">
                            <div className="flex items-center gap-2 mb-4">
                                <span className="material-symbols-rounded text-rose-200" aria-hidden="true">bolt</span>
                                <h3 className="font-bold text-lg">Metabolismo Basal</h3>
                            </div>
                            <div className="flex items-baseline gap-2">
                                <span className="text-4xl font-black tabular-nums">{tmb}</span>
                                <span className="text-sm font-bold opacity-80">kcal/dia</span>
                            </div>
                            <p className="text-xs opacity-90 mt-4 leading-relaxed bg-white/10 p-3 rounded-2xl tabular-nums">
                                Calculado via equação de Mifflin-St Jeor ({metabolic.sanitizedWeightKg} kg, {metabolic.sanitizedHeightCm} cm, {metabolic.resolvedAge} anos).
                            </p>
                        </div>
                    </section>
                )}

                {/* Maintenance Section */}
                {tmb > 0 && (
                    <section className="bg-emerald-500 dark:bg-emerald-600 p-6 rounded-[2.5rem] text-white shadow-xl shadow-emerald-500/20 relative overflow-hidden animate-slide-up">
                        <div className="absolute top-0 right-0 p-8 opacity-10">
                            <span className="material-symbols-rounded text-8xl" aria-hidden="true">favorite</span>
                        </div>
                        <div className="relative z-10">
                            <div className="flex items-center gap-2 mb-2">
                                <span className="material-symbols-rounded text-emerald-200" aria-hidden="true">restaurant</span>
                                <h3 className="font-bold text-lg text-emerald-50/90">Nutrição é a chave</h3>
                            </div>
                            <p className="text-sm text-emerald-50/90 mb-6 tabular-nums">
                                Estimativa para manutenção de peso ({metabolic.activityLabel} • {metabolic.activityMultiplier}x).
                            </p>

                            <div className="flex flex-col gap-4">
                                <div className="flex items-center justify-between bg-white/10 p-4 rounded-2xl border border-white/10">
                                    <div className="flex flex-col">
                                        <span className="text-[10px] uppercase font-black tracking-widest opacity-80">Gasto Basal (TMB)</span>
                                        <span className="text-lg font-bold tabular-nums">{tmb} kcal</span>
                                    </div>
                                    <div className="flex flex-col items-end">
                                        <span className="text-[10px] uppercase font-black tracking-widest opacity-80">Manutenção</span>
                                        <span className="text-lg font-bold tabular-nums">~{maintenance} kcal</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>
                )}

                {/* Evolution Summary Cards */}
                <section className="grid grid-cols-2 gap-3 animate-slide-up">
                    <div className="bg-sky-50 dark:bg-sky-900/10 p-5 rounded-3xl border border-sky-100 dark:border-sky-500/10">
                        <p className="text-[10px] font-black text-sky-600 dark:text-sky-400 uppercase tracking-widest mb-1">Peso Inicial</p>
                        <div className="flex items-baseline gap-1">
                            <span className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                                {weightHistory.length > 0 ? weightHistory[0].weight_kg : '-'}
                            </span>
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">kg</span>
                        </div>
                    </div>
                    <div className="bg-emerald-50 dark:bg-emerald-900/10 p-5 rounded-3xl border border-emerald-100 dark:border-emerald-500/10">
                        <p className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-widest mb-1">Diferença</p>
                        <div className="flex items-baseline gap-1">
                            <span className="text-2xl font-black text-slate-900 dark:text-white tabular-nums">
                                {(() => {
                                    if (weightHistory.length < 2) return '-';
                                    const first = weightHistory[0].weight_kg;
                                    const last = weightHistory[weightHistory.length - 1].weight_kg;
                                    const diff = (last - first).toFixed(1);
                                    return diff.startsWith('-') ? diff : `+${diff}`;
                                })()}
                            </span>
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">kg</span>
                        </div>
                    </div>
                </section>

                {/* Weight History Chart */}
                {weightHistory.length > 0 && (
                    <section className="bg-white dark:bg-slate-800 p-6 rounded-[2rem] shadow-soft border border-slate-100 dark:border-slate-700 animate-slide-up">
                        <div className="flex items-center justify-between mb-4">
                            <div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Evolução de Peso</h3>
                                <p className="text-xs text-slate-500">Seu progresso ao longo do tempo</p>
                            </div>
                            <div className="w-10 h-10 bg-success/10 rounded-xl flex items-center justify-center text-success">
                                <span className="material-symbols-rounded">trending_up</span>
                            </div>
                        </div>
                        <div className="h-48 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={weightHistory.map(h => ({
                                    weight: h.weight_kg,
                                    date: formatDateBR(h.recorded_at, { day: '2-digit', month: '2-digit' })
                                }))}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-slate-200, #E2E8F0)" />
                                    <XAxis
                                        dataKey="date"
                                        axisLine={false}
                                        tickLine={false}
                                        tick={{ fontSize: 10, fill: 'var(--color-slate-500, #64748B)' }}
                                    />
                                    <YAxis
                                        hide
                                        domain={['auto', 'auto']}
                                    />
                                    <Tooltip
                                        content={({ active, payload, label }) => {
                                            if (active && payload && payload.length) {
                                                return (
                                                    <div className="bg-white dark:bg-slate-800 p-2.5 rounded-2xl shadow-elevated border border-slate-100 dark:border-slate-700 text-xs">
                                                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">{label}</p>
                                                        <p className="font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                                                            <span className="w-2 h-2 rounded-full bg-primary inline-block"></span>
                                                            {payload[0].value} kg
                                                        </p>
                                                    </div>
                                                );
                                            }
                                            return null;
                                        }}
                                    />
                                    <Line
                                        type="monotone"
                                        dataKey="weight"
                                        stroke="var(--color-primary, #0ea5e9)"
                                        strokeWidth={3}
                                        dot={{ r: 4, fill: 'var(--color-primary, #0ea5e9)', strokeWidth: 2, stroke: '#fff' }}
                                        activeDot={{ r: 6, fill: 'var(--color-primary, #0ea5e9)', strokeWidth: 0 }}
                                    />
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </section>
                )}

                {/* Evolution Section */}
                <section className="space-y-4 animate-slide-up pt-4">
                    <div className="flex items-center justify-between px-2">
                        <div className="flex items-center gap-2">
                            <span className="material-symbols-rounded text-primary" aria-hidden="true">photo_library</span>
                            <h3 className="text-lg font-black text-slate-900 dark:text-white">Galeria de Evolução</h3>
                        </div>
                        <p className="text-[10px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest">Seu Olhar No Espelho</p>
                    </div>
                    <div className="bg-white dark:bg-slate-800 p-2 rounded-[2.5rem] shadow-soft border border-slate-100 dark:border-slate-700">
                        <EvolutionGallery />
                    </div>
                </section>

                {/* Preferences Section */}
                <section className="space-y-3 animate-slide-up">
                    <h3 className="text-sm font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider ml-1">Experiência</h3>
                    <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden divide-y divide-slate-100 dark:divide-slate-700">
                        <div className="flex items-center justify-between p-5">
                            <div className="flex items-center gap-4">
                                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${preferences.focusMode ? 'bg-primary/10 text-primary' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                                    <span className="material-symbols-rounded" aria-hidden="true">select_window</span>
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-900 dark:text-white">Modo Foco</p>
                                    <p className="text-[10px] text-slate-600 dark:text-slate-300 font-bold uppercase tracking-wider">Destaca exercício atual</p>
                                </div>
                            </div>
                            <ToggleSwitch
                                checked={Boolean(preferences.focusMode)}
                                onChange={(checked) => updatePreferences(buildFocusModeUpdate(checked))}
                                label="Alternar Modo Foco"
                            />
                        </div>
                    </div>
                </section>

                {/* Settings Section */}
                <section className="space-y-3 animate-slide-up">
                    <h3 className="text-sm font-semibold text-slate-600 dark:text-slate-300 uppercase tracking-wider ml-1">Configurações</h3>
                    <div className="space-y-3">
                        <InstallTutorial />
                        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-soft border border-slate-100 dark:border-slate-700 overflow-hidden divide-y divide-slate-100 dark:divide-slate-700">
                            <Link to={studentTutorialUrl(0)} data-testid="student-tutorial-start" className="flex items-center justify-between p-4 min-h-[48px] hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 rounded-xl bg-sky-50 dark:bg-sky-900/20 text-primary"><span className="material-symbols-rounded" aria-hidden="true">help</span></div>
                                    <div><p className="text-sm font-medium text-slate-900 dark:text-white">Tutorial</p><p className="text-xs text-slate-600 dark:text-slate-300">Aprenda a usar seus treinos, passo a passo</p></div>
                                </div>
                                <span className="material-symbols-rounded text-slate-400" aria-hidden="true">chevron_right</span>
                            </Link>
                            <Link to="/student/settings/notifications" className="flex items-center justify-between p-4 min-h-[48px] hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 rounded-xl bg-sky-50 dark:bg-sky-900/20 text-primary">
                                        <span className="material-symbols-rounded" aria-hidden="true">notifications</span>
                                    </div>
                                    <p className="text-sm font-medium text-slate-900 dark:text-white">Notificações</p>
                                </div>
                                <span className="material-symbols-rounded text-slate-400 group-hover:translate-x-1 transition-transform" aria-hidden="true">chevron_right</span>
                            </Link>
                            <Link to="/student/settings/privacy" className="flex items-center justify-between p-4 min-h-[48px] hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 text-success">
                                        <span className="material-symbols-rounded" aria-hidden="true">shield</span>
                                    </div>
                                    <p className="text-sm font-medium text-slate-900 dark:text-white">Privacidade</p>
                                </div>
                                <span className="material-symbols-rounded text-slate-400 group-hover:translate-x-1 transition-transform" aria-hidden="true">chevron_right</span>
                            </Link>
                        </div>
                    </div>
                </section>

                {/* Logout Button */}
                <div className="pt-2 pb-6">
                    <button
                        type="button"
                        onClick={() => setIsSignOutModalOpen(true)}
                        aria-label="Sair da conta e encerrar sessão"
                        className="w-full min-h-[52px] p-4 rounded-2xl border-2 border-danger/20 bg-danger/5 text-danger font-bold flex items-center justify-center gap-2 hover:bg-danger/10 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                    >
                        <span className="material-symbols-rounded" aria-hidden="true">logout</span>
                        Sair da Conta
                    </button>
                </div>

                <ConfirmDialog
                    isOpen={isSignOutModalOpen}
                    title="Deseja realmente sair?"
                    description="Sua sessão será encerrada e você precisará informar suas credenciais para entrar novamente."
                    confirmText="Sim, sair da conta"
                    cancelText="Permanecer logado"
                    isDestructive={true}
                    isLoading={isSigningOut}
                    onConfirm={handleConfirmSignOut}
                    onClose={() => setIsSignOutModalOpen(false)}
                />
            </div>
        </MainLayout>
    );
};

export default StudentProfile;
