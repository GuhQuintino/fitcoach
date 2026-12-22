import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabaseClient';
import { useNavigate, Navigate } from 'react-router-dom';
import { formatToWhatsappUrl } from '../utils/phoneUtils';
import { getFirstName } from '../utils/textUtils';
import { getAccessBlockReason, getDefaultHomeRoute } from '../utils/accessControl';

const WaitingApproval: React.FC = () => {
    const {
        signOut,
        refreshProfile,
        role,
        status,
        expiresAt,
        coachExpiresAt,
        loading: authLoading,
        user
    } = useAuth();
    const navigate = useNavigate();
    const [contactPhone, setContactPhone] = useState<string | null>(null);
    const [contactName, setContactName] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    const blockReason = getAccessBlockReason({ role, status, expiresAt, coachExpiresAt });

    const ADMIN_WHATSAPP = '5511992616777';

    useEffect(() => {
        if (blockReason !== 'pending') return;

        const fetchContactInfo = async () => {
            if (!user) return;

            if (role === 'coach') {
                setContactPhone(ADMIN_WHATSAPP);
                setContactName('Administrador');
            } else if (role === 'student') {
                try {
                    // Buscar o coach_id do aluno nos metadados ou na tabela
                    const { data: studentData } = await supabase
                        .from('students_data')
                        .select('coach_id')
                        .eq('id', user.id)
                        .maybeSingle();

                    const sData = studentData as { coach_id?: string } | null;
                    if (sData?.coach_id) {
                        const { data: coachData } = await supabase
                            .from('profiles')
                            .select('full_name, phone')
                            .eq('id', sData.coach_id)
                            .maybeSingle();

                        const cData = coachData as { full_name?: string; phone?: string } | null;
                        if (cData) {
                            setContactName(cData.full_name || null);
                            setContactPhone(cData.phone?.replace(/\D/g, '') || null);
                        }
                    }
                } catch (error) {
                    console.error('Erro ao buscar contato do coach:', error);
                }
            }
            setLoading(false);
        };

        fetchContactInfo();
    }, [role, user, blockReason]);

    // Listener para atualização automática quando aprovado
    useEffect(() => {
        if (!user || blockReason !== 'pending') return;

        const channel = supabase
            .channel('approval_status')
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'profiles',
                    filter: `id=eq.${user.id}`
                },
                async (payload: any) => {
                    if (payload.new.status === 'active') {
                        await refreshProfile();
                        navigate(getDefaultHomeRoute(role), { replace: true });
                    }
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [user, role, blockReason, refreshProfile, navigate]);

    // Se a conta já foi aprovada (ou redirecionada por cache antigo), sai imediatamente da tela de espera
    if (!authLoading && blockReason === null && role) {
        return <Navigate to={getDefaultHomeRoute(role)} replace />;
    }

    if (!authLoading && (blockReason === 'expired' || blockReason === 'coach_expired')) {
        return (
            <Navigate
                to="/subscription-expired"
                replace
                state={blockReason === 'coach_expired' ? { coachExpired: true } : undefined}
            />
        );
    }

    const handleSignOut = async () => {
        await signOut();
        navigate('/login');
    };

    const userName = user?.user_metadata?.full_name || 'Novo Usuário';

    const coachName = getFirstName(contactName, 'Gustavo');
    const whatsappMessage = `Olá ${coachName}! Meu nome é ${userName} e acabei de criar minha conta no Fitcoach. Poderia liberar meu acesso?`;

    const whatsappLink = formatToWhatsappUrl(contactPhone, whatsappMessage);

    return (
        <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-900 text-center">
            <div className="w-full max-w-sm bg-white dark:bg-slate-800 p-8 rounded-[2.5rem] shadow-2xl border border-white dark:border-slate-700">
                <div className="w-20 h-20 bg-amber-100 dark:bg-amber-900/30 rounded-3xl flex items-center justify-center mx-auto mb-6 text-amber-500">
                    <span className="material-symbols-rounded text-5xl">hourglass_empty</span>
                </div>

                <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white mb-4">
                    Conta em Análise
                </h1>

                <p className="text-slate-500 dark:text-slate-400 text-sm mb-6 leading-relaxed">
                    Olá <strong>{userName.split(' ')[0]}</strong>! Sua conta está sendo revisada. <br />
                    {role === 'coach'
                        ? 'Um administrador liberará seu acesso em breve.'
                        : `O treinador ${getFirstName(contactName, 'seu treinador')} liberará seu acesso em breve.`
                    }
                </p>

                <div className="space-y-4">
                    <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Status</p>
                        <p className="text-sm font-bold text-amber-500 flex items-center justify-center gap-2">
                            <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-ping"></span>
                            Aguardando Aprovação
                        </p>
                    </div>

                    {whatsappLink && (
                        <a
                            href={whatsappLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Avisar treinador sobre o cadastro no WhatsApp"
                            className="w-full min-h-[44px] bg-emerald-500 hover:bg-emerald-600 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98]"
                        >
                            <span className="material-symbols-rounded" aria-hidden="true">chat</span>
                            Avisar no WhatsApp
                        </a>
                    )}

                    <button
                        type="button"
                        onClick={handleSignOut}
                        aria-label="Sair da conta e voltar ao login"
                        className="w-full py-4 text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-red-500 transition-colors uppercase tracking-widest"
                    >
                        Sair da Conta
                    </button>
                </div>
            </div>

            <p className="mt-8 text-xs text-slate-400 dark:text-slate-600 font-bold uppercase tracking-widest">
                Fitcoach Pro © {new Date().getFullYear()}
            </p>
        </div>
    );
};

export default WaitingApproval;
