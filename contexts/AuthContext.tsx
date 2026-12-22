import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode, useMemo } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import toast from 'react-hot-toast';
import { removeActiveWorkout } from '../utils/activeWorkoutStorage';
import {
    UserPreferences,
    DEFAULT_USER_PREFERENCES,
    normalizeUserPreferences
} from '../utils/userPreferences';
import {
    UserRole,
    AccessBlockReason,
    canUnlockImmediatelyFromCache,
    getAccessBlockReason
} from '../utils/accessControl';

export type { UserPreferences };

type Role = UserRole;

export interface RefreshProfileResult {
    synced: boolean;
    blockReason: AccessBlockReason;
}

interface AuthContextType {
    session: Session | null;
    user: User | null;
    role: Role;
    avatarUrl: string | null;
    status: string | null;
    expiresAt: string | null;
    coachExpiresAt: string | null;
    preferences: UserPreferences;
    loading: boolean;
    signOut: () => Promise<void>;
    refreshProfile: () => Promise<RefreshProfileResult>;
    updatePreferences: (prefs: Partial<UserPreferences>) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface CachedAuthProfile {
    role: Role;
    status: string | null;
    avatarUrl: string | null;
    expiresAt: string | null;
    coachExpiresAt: string | null;
    preferences: UserPreferences;
}

const PROFILE_REVALIDATE_INTERVAL_MS = 5 * 60 * 1000;

const getCachedAuthProfile = (userId: string): CachedAuthProfile | null => {
    try {
        const raw = localStorage.getItem(`fc_auth_profile_${userId}`);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

const setCachedAuthProfile = (userId: string, data: CachedAuthProfile): void => {
    try {
        localStorage.setItem(`fc_auth_profile_${userId}`, JSON.stringify(data));
    } catch {}
};

const removeCachedAuthProfile = (userId: string): void => {
    try {
        localStorage.removeItem(`fc_auth_profile_${userId}`);
    } catch {}
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [session, setSession] = useState<Session | null>(null);
    const [user, setUser] = useState<User | null>(null);
    const [role, setRole] = useState<Role>(null);
    const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
    const [status, setStatus] = useState<string | null>(null);
    const [expiresAt, setExpiresAt] = useState<string | null>(null);
    const [coachExpiresAt, setCoachExpiresAt] = useState<string | null>(null);
    const [preferences, setPreferences] = useState<UserPreferences>({ ...DEFAULT_USER_PREFERENCES });
    const [loading, setLoading] = useState(true);

    const isMountedRef = React.useRef(true);
    const prevUserId = React.useRef<string | null>(null);
    const inFlightProfileFetchRef = React.useRef<{ userId: string; promise: Promise<RefreshProfileResult> } | null>(null);
    const lastProfileFetchAtRef = React.useRef<number>(0);

    const setPreferencesIfChanged = useCallback((nextPrefs: UserPreferences) => {
        setPreferences(prev =>
            JSON.stringify(prev) === JSON.stringify(nextPrefs) ? prev : nextPrefs
        );
    }, []);

    const applyCachedProfile = useCallback((userId: string): CachedAuthProfile | null => {
        const cached = getCachedAuthProfile(userId);
        if (cached) {
            setRole(cached.role ?? null);
            setStatus(cached.status ?? null);
            setAvatarUrl(cached.avatarUrl ?? null);
            setExpiresAt(cached.expiresAt ?? null);
            setCoachExpiresAt(cached.coachExpiresAt ?? null);
            if (cached.preferences) {
                setPreferencesIfChanged(normalizeUserPreferences(cached.preferences));
            }
            return cached;
        }
        return null;
    }, [setPreferencesIfChanged]);

    const fetchUserProfile = useCallback(async (userId: string, fallbackMetaRole?: Role): Promise<RefreshProfileResult> => {
        if (!userId) return { synced: false, blockReason: null };

        if (inFlightProfileFetchRef.current?.userId === userId) {
            return inFlightProfileFetchRef.current.promise;
        }

        const promise = (async (): Promise<RefreshProfileResult> => {
            try {
                // First, fetch the core profile to get the role and preferences
                const { data: profile, error } = await supabase
                    .from('profiles')
                    .select('role, status, avatar_url, preferences')
                    .eq('id', userId)
                    .single();

                if (error) throw error;
                if (!isMountedRef.current || prevUserId.current !== userId) {
                    return { synced: false, blockReason: null };
                }

                let resolvedRole: Role = null;
                let resolvedStatus: string | null = null;
                let resolvedAvatar: string | null = null;
                let resolvedExpiresAt: string | null = null;
                let resolvedCoachExpiresAt: string | null = null;
                let resolvedPrefs: UserPreferences = { ...DEFAULT_USER_PREFERENCES };

                if (profile) {
                    resolvedRole = profile.role as Role;
                    resolvedStatus = profile.status;
                    resolvedAvatar = profile.avatar_url;
                    if (profile.preferences) {
                        resolvedPrefs = normalizeUserPreferences(profile.preferences);
                    }

                    // Fetch extra data based on role before finalizing cache/state
                    if (profile.role === 'coach') {
                        const { data: coachData, error: coachError } = await supabase
                            .from('coaches_data')
                            .select('subscription_expires_at')
                            .eq('id', userId)
                            .single();
                        if (coachError && coachError.code !== 'PGRST116') throw coachError;
                        resolvedExpiresAt = coachData?.subscription_expires_at ?? null;
                    } else if (profile.role === 'student') {
                        const { data: studentData, error: studentError } = await supabase
                            .from('students_data')
                            .select('consultancy_expires_at, coach_id')
                            .eq('id', userId)
                            .single();
                        if (studentError && studentError.code !== 'PGRST116') throw studentError;

                        if (studentData) {
                            resolvedExpiresAt = studentData.consultancy_expires_at ?? null;

                            if (studentData.coach_id) {
                                const { data: coachDataDesc, error: coachDescError } = await supabase
                                    .from('coaches_data')
                                    .select('subscription_expires_at')
                                    .eq('id', studentData.coach_id)
                                    .single();
                                if (coachDescError && coachDescError.code !== 'PGRST116') throw coachDescError;
                                resolvedCoachExpiresAt = coachDataDesc?.subscription_expires_at ?? null;
                            }
                        }
                    }

                    if (!isMountedRef.current || prevUserId.current !== userId) {
                        return { synced: false, blockReason: null };
                    }

                    setRole(resolvedRole);
                    setStatus(resolvedStatus);
                    setAvatarUrl(resolvedAvatar);
                    setExpiresAt(resolvedExpiresAt);
                    setCoachExpiresAt(resolvedCoachExpiresAt);
                    setPreferencesIfChanged(resolvedPrefs);
                    lastProfileFetchAtRef.current = Date.now();

                    // Salva no cache local para resiliência offline
                    setCachedAuthProfile(userId, {
                        role: resolvedRole,
                        status: resolvedStatus,
                        avatarUrl: resolvedAvatar,
                        expiresAt: resolvedExpiresAt,
                        coachExpiresAt: resolvedCoachExpiresAt,
                        preferences: resolvedPrefs
                    });

                    return {
                        synced: true,
                        blockReason: getAccessBlockReason({
                            role: resolvedRole,
                            status: resolvedStatus,
                            expiresAt: resolvedExpiresAt,
                            coachExpiresAt: resolvedCoachExpiresAt
                        })
                    };
                } else if (fallbackMetaRole) {
                    const fallbackStatus = fallbackMetaRole === 'admin' ? 'active' : 'pending';
                    setRole(fallbackMetaRole);
                    setStatus(fallbackStatus);
                    return {
                        synced: true,
                        blockReason: getAccessBlockReason({
                            role: fallbackMetaRole,
                            status: fallbackStatus,
                            expiresAt: null,
                            coachExpiresAt: null
                        })
                    };
                }
                return { synced: true, blockReason: null };
            } catch (error: any) {
                if (!isMountedRef.current || prevUserId.current !== userId) {
                    return { synced: false, blockReason: null };
                }
                console.warn('[AuthContext] Falha na busca online do perfil, utilizando cache:', error);

                const cached = applyCachedProfile(userId);
                if (!cached && fallbackMetaRole) {
                    setRole(fallbackMetaRole);
                    setStatus('active');
                    return { synced: false, blockReason: null };
                }
                return {
                    synced: false,
                    blockReason: cached ? getAccessBlockReason(cached) : null
                };
            } finally {
                if (inFlightProfileFetchRef.current?.userId === userId) {
                    inFlightProfileFetchRef.current = null;
                }
                if (isMountedRef.current && prevUserId.current === userId) {
                    setLoading(false);
                }
            }
        })();

        inFlightProfileFetchRef.current = { userId, promise };
        return promise;
    }, [applyCachedProfile, setPreferencesIfChanged]);

    useEffect(() => {
        isMountedRef.current = true;

        const hydrateForUser = (targetUser: User) => {
            if (prevUserId.current === targetUser.id) {
                return;
            }
            prevUserId.current = targetUser.id;
            const cached = applyCachedProfile(targetUser.id);
            if (canUnlockImmediatelyFromCache(cached)) {
                // Libera a interface imediatamente apenas se o cache indicar acesso válido (Stale-While-Revalidate).
                // Se o cache indicar expirado ou pendente, aguarda validação online antes de redirecionar para bloqueio.
                setLoading(false);
            } else {
                setLoading(true);
            }
            const metaRole = (targetUser.user_metadata?.role as Role) ?? null;
            fetchUserProfile(targetUser.id, metaRole);
        };

        // Obter sessão inicial
        supabase.auth.getSession().then(({ data: { session: initialSession } }) => {
            if (!isMountedRef.current) return;
            setSession(initialSession);
            const initialUser = initialSession?.user ?? null;
            setUser(prev => (prev && initialUser && prev.id === initialUser.id ? prev : initialUser));

            if (initialUser) {
                hydrateForUser(initialUser);
            } else {
                setLoading(false);
            }
        });

        // Escutar mudanças na autenticação (inclusive TOKEN_REFRESHED ao desbloquear a tela)
        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, newSession) => {
            if (!isMountedRef.current) return;
            setSession(newSession);
            const currentUser = newSession?.user ?? null;

            // CRÍTICO: Preserva a mesma referência de objeto `user` se o `id` não mudou.
            // Isso impede que desbloquear o celular dispare useEffect([user]) em todas as páginas!
            setUser(prev => (prev && currentUser && prev.id === currentUser.id ? prev : currentUser));

            if (currentUser) {
                hydrateForUser(currentUser);
            } else {
                prevUserId.current = null;
                lastProfileFetchAtRef.current = 0;
                inFlightProfileFetchRef.current = null;
                setRole(null);
                setAvatarUrl(null);
                setStatus(null);
                setExpiresAt(null);
                setCoachExpiresAt(null);
                setPreferences({ ...DEFAULT_USER_PREFERENCES });
                setLoading(false);
            }
        });

        return () => {
            isMountedRef.current = false;
            subscription.unsubscribe();
        };
    }, [applyCachedProfile, fetchUserProfile]);

    // Revalida perfil ao retornar ao app ou reconectar à internet:
    // - Imediatamente quando o usuário está em estado bloqueado (renovação/aprovação recém-feita)
    // - Periodicamente (5 min) para manter validade atualizada em PWAs abertos por longos períodos
    useEffect(() => {
        if (!user?.id) return;

        const revalidateIfNeeded = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }
            const isCurrentlyBlocked = getAccessBlockReason({
                role,
                status,
                expiresAt,
                coachExpiresAt
            }) !== null;

            const elapsed = Date.now() - lastProfileFetchAtRef.current;
            if (isCurrentlyBlocked || elapsed >= PROFILE_REVALIDATE_INTERVAL_MS) {
                const metaRole = (user.user_metadata?.role as Role) ?? null;
                fetchUserProfile(user.id, metaRole);
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                revalidateIfNeeded();
            }
        };

        const handleOnline = () => {
            revalidateIfNeeded();
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('online', handleOnline);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('online', handleOnline);
        };
    }, [user?.id, role, status, expiresAt, coachExpiresAt, fetchUserProfile]);

    const refreshProfile = useCallback(async (): Promise<RefreshProfileResult> => {
        if (!user?.id) return { synced: false, blockReason: null };
        const metaRole = (user.user_metadata?.role as Role) ?? null;
        return fetchUserProfile(user.id, metaRole);
    }, [user, fetchUserProfile]);

    // Real-time listener for coaches to receive student sign-up notifications
    useEffect(() => {
        if (role !== 'coach' || !user) return;

        const channel = supabase
            .channel('coach_notifications')
            .on(
                'postgres_changes',
                {
                    event: 'INSERT',
                    schema: 'public',
                    table: 'students_data',
                    filter: `coach_id=eq.${user.id}`
                },
                async (payload) => {
                    // Fetch student name for the notification
                    const { data: profile } = await supabase
                        .from('profiles')
                        .select('full_name')
                        .eq('id', payload.new.id)
                        .single();

                    const studentName = profile?.full_name || 'Um novo aluno';
                    toast.success(`${studentName} acabou de se cadastrar usando seu link!`, {
                        duration: 6000,
                        icon: '👋',
                        style: {
                            borderRadius: '16px',
                            background: '#0f172a',
                            color: '#fff',
                            fontSize: '14px',
                            fontWeight: 'bold'
                        }
                    });
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [role, user?.id]);

    const signOut = async () => {
        if (user) {
            removeCachedAuthProfile(user.id);
            removeActiveWorkout(user.id);
        }
        await supabase.auth.signOut();
        prevUserId.current = null;
        lastProfileFetchAtRef.current = 0;
        inFlightProfileFetchRef.current = null;
        setRole(null);
        setStatus(null);
        setExpiresAt(null);
        setCoachExpiresAt(null);
        setSession(null);
        setUser(null);
        setPreferences({ ...DEFAULT_USER_PREFERENCES });
    };

    const updatePreferences = async (newPrefs: Partial<UserPreferences>) => {
        if (!user) return;
        try {
            const updated = normalizeUserPreferences({ ...preferences, ...newPrefs });
            const { error } = await supabase
                .from('profiles')
                .update({ preferences: updated })
                .eq('id', user.id);

            if (error) throw error;
            setPreferences(updated);

            const cached = getCachedAuthProfile(user.id);
            if (cached) {
                setCachedAuthProfile(user.id, { ...cached, preferences: updated });
            }
        } catch (error) {
            console.error('Error updating preferences:', error);
            toast.error('Erro ao salvar preferências.');
        }
    };

    const value = useMemo(() => ({
        session,
        user,
        role,
        avatarUrl,
        status,
        expiresAt,
        coachExpiresAt,
        preferences,
        loading,
        signOut,
        refreshProfile,
        updatePreferences
    }), [session, user, role, avatarUrl, status, expiresAt, coachExpiresAt, preferences, loading, refreshProfile]);

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
