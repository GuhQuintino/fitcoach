import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabaseClient';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { formatToWhatsappUrl } from '../utils/phoneUtils';
import { formatDateBR } from '../utils/dateTime';
import { getAccessBlockReason, getDefaultHomeRoute } from '../utils/accessControl';

const SubscriptionExpired: React.FC = () => {
    const {
        role,
        status,
        expiresAt,
        coachExpiresAt,
        loading: authLoading,
        signOut,
        refreshProfile,
        user
    } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const blockReason = getAccessBlockReason({ role, status, expiresAt, coachExpiresAt });
    const isCoachBlock =
        blockReason === 'coach_expired' ||
        (blockReason !== 'expired' && Boolean((location.state as any)?.coachExpired));

    const [coachPhone, setCoachPhone] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [checkingAccess, setCheckingAccess] = useState(false);

    const ADMIN_WHATSAPP = '5511992616777';

    useEffect(() => {
        if (blockReason === null || blockReason === 'pending') {
            return;
        }

        const fetchCoachPhone = async () => {
            if (role === 'student' && user) {
                try {
                    // Buscar o coach_id do aluno
                    const { data: studentData } = await supabase
                        .from('students_data')
                        .select('coach_id')
                        .eq('id', user.id)
                        .maybeSingle();

                    const sData = studentData as { coach_id?: string } | null;
                    if (sData?.coach_id) {
                        // Buscar o telefone do coach
                        const { data: coachData } = await supabase
                            .from('coaches_data')
                            .select('phone')
                            .eq('id', sData.coach_id)
                            .maybeSingle();

                        const cData = coachData as { phone?: string } | null;
                        setCoachPhone(cData?.phone ? cData.phone.replace(/\D/g, '') : null);
                    }
                } catch (error) {
                    console.error('Erro ao buscar telefone do coach:', error);
                }
            }
            setLoading(false);
        };

        fetchCoachPhone();
    }, [role, user, blockReason]);

    // Listener em tempo real para liberar o acesso automaticamente assim que o plano for renovado
    useEffect(() => {
        if (!user?.id || (role !== 'student' && role !== 'coach')) return;
        if (blockReason !== 'expired' && blockReason !== 'coach_expired') return;

        const targetTable = role === 'student' ? 'students_data' : 'coaches_data';
        const channel = supabase
            .channel(`subscription_renewal_${user.id}`)
            .on(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: targetTable,
                    filter: `id=eq.${user.id}`
                },
                () => {
                    refreshProfile();
                }
            )
            .subscribe();

        return () => {
            supabase.removeChannel(channel);
        };
    }, [user?.id, role, blockReason, refreshProfile]);

    // Se o acesso já estiver válido (ex: plano renovado ou abertura com hash salvo), sai imediatamente da tela de bloqueio
    if (!authLoading && blockReason === null && role) {
        return <Navigate to={getDefaultHomeRoute(role)} replace />;
    }

    if (!authLoading && blockReason === 'pending') {
        return <Navigate to="/waiting-approval" replace />;
    }

    const handleCheckAccess = async () => {
        setCheckingAccess(true);
        try {
            const result = await refreshProfile();
            if (!result.synced) {
                toast.error('Não foi possível verificar sua assinatura agora. Confira sua conexão e tente novamente.');
            } else if (result.blockReason === null) {
                toast.success('Acesso liberado! Redirecionando...');
            } else {
                toast('Seu acesso ainda consta como vencido. Se acabou de renovar, aguarde alguns instantes ou avise seu treinador.', {
                    icon: '🔄'
                });
            }
        } finally {
            setCheckingAccess(false);
        }
    };

    const handleSignOut = async () => {
        await signOut();
        navigate('/login');
    };

    const whatsappNumber = role === 'coach' ? ADMIN_WHATSAPP : coachPhone;
    const contactName = role === 'coach' ? 'Administrador' : 'seu Treinador';

    const whatsappLink = formatToWhatsappUrl(whatsappNumber, 'Olá! Meu acesso ao Fitcoach expirou e gostaria de renovar.');

    const formattedDate = (() => {
        const dateToFormat = isCoachBlock ? coachExpiresAt : expiresAt;
        if (!dateToFormat) return 'Data Indisponível';
        const formatted = formatDateBR(dateToFormat, { day: '2-digit', month: 'long', year: 'numeric' });
        return formatted || 'Data Inválida';
    })();

    return (
        <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 dark:bg-slate-900 text-center">
            <div className="w-full max-w-md bg-white dark:bg-slate-800 p-8 rounded-[2.5rem] shadow-2xl border border-white dark:border-slate-700 animate-slide-up">
                <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-3xl flex items-center justify-center mx-auto mb-6 text-red-500">
                    <span className="material-symbols-rounded text-5xl">event_busy</span>
                </div>

                <h1 className="text-2xl font-display font-bold text-slate-900 dark:text-white mb-2">
                    {isCoachBlock ? 'Acesso do Coach Suspenso' : 'Seu Acesso Expirou'}
                </h1>

                <p className="text-slate-500 dark:text-slate-400 text-sm mb-6 leading-relaxed">
                    {isCoachBlock
                        ? 'O período de acesso do seu treinador terminou em:'
                        : 'Seu período de acesso terminou em:'} <br />
                    <strong className="text-slate-900 dark:text-slate-200">{formattedDate}</strong>.
                </p>

                <div className="p-5 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700 mb-6">
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
                        {isCoachBlock
                            ? `Para continuar seus treinos, entre em contato com ${contactName} para que ele possa regularizar a assinatura da plataforma.`
                            : `Para continuar utilizando todas as funcionalidades do Fitcoach, entre em contato com ${contactName} para renovar sua assinatura.`}
                    </p>

                    {!isCoachBlock && role === 'student' && (
                        <a
                            href="https://www.gqfit.com.br/planos"
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Renovar assinatura pelo site com liberação imediata"
                            className="w-full min-h-[44px] bg-primary hover:bg-primary/90 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg shadow-primary/20 transition-all active:scale-[0.98] mb-3 text-xs"
                        >
                            <span className="material-symbols-rounded text-base" aria-hidden="true">shopping_cart</span>
                            Renovar pelo Site (Liberação Imediata)
                        </a>
                    )}

                    {whatsappLink ? (
                        <a
                            href={whatsappLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Renovar assinatura via atendimento no WhatsApp"
                            className="w-full min-h-[44px] bg-emerald-500 hover:bg-emerald-600 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98] text-xs"
                        >
                            <span className="material-symbols-rounded text-base" aria-hidden="true">chat</span>
                            Renovar via WhatsApp
                        </a>
                    ) : (
                        <p className="text-xs text-amber-500 font-bold">
                            {loading ? 'Carregando contato...' : 'Telefone de contato não disponível.'}
                        </p>
                    )}
                </div>

                <div className="flex flex-col gap-2">
                    <button
                        type="button"
                        onClick={handleCheckAccess}
                        disabled={checkingAccess}
                        aria-label="Verificar novamente se o acesso já foi renovado"
                        className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-slate-100 dark:bg-slate-700/60 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                        <span
                            className={`material-symbols-rounded text-base ${checkingAccess ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                        >
                            refresh
                        </span>
                        {checkingAccess ? 'Verificando acesso...' : 'Já renovei? Verificar acesso'}
                    </button>

                    <button
                        type="button"
                        onClick={handleSignOut}
                        aria-label="Sair da conta e voltar ao login"
                        className="py-4 text-xs font-bold text-slate-600 dark:text-slate-400 hover:text-red-500 uppercase tracking-widest transition-colors"
                    >
                        Sair da Conta
                    </button>

                    <p className="text-[10px] text-slate-500 dark:text-slate-500 uppercase font-bold tracking-tighter">
                        ID: {user?.id}
                    </p>
                </div>
            </div>

            <p className="mt-8 text-xs text-slate-400 dark:text-slate-600 font-bold uppercase tracking-widest">
                Fitcoach Pro © {new Date().getFullYear()}
            </p>
        </div>
    );
};

export default SubscriptionExpired;
