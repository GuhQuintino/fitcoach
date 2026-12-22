import { parseDateSafe } from './dateTime';

export type UserRole = 'admin' | 'coach' | 'student' | null;

export type AccessBlockReason = 'pending' | 'expired' | 'coach_expired' | null;

export interface AccessSnapshot {
    role: UserRole;
    status: string | null;
    expiresAt: string | null;
    coachExpiresAt: string | null;
}

export const ACCESS_GRACE_PERIOD_DAYS = 1;

/**
 * Verifica se uma data de expiração já ultrapassou o período de tolerância (padrão: 1 dia).
 */
export function isDatePastGracePeriod(
    dateInput: string | null | undefined,
    now: Date = new Date(),
    graceDays: number = ACCESS_GRACE_PERIOD_DAYS
): boolean {
    if (!dateInput) return false;
    const parsed = parseDateSafe(dateInput);
    if (!parsed) return false;

    const graceDate = new Date(parsed.getTime());
    graceDate.setDate(graceDate.getDate() + graceDays);
    return now.getTime() > graceDate.getTime();
}

/**
 * Avalia de forma canônica se o usuário deve ser bloqueado no roteamento.
 * Retorna null quando o acesso está liberado.
 */
export function getAccessBlockReason(
    snapshot: AccessSnapshot,
    now: Date = new Date()
): AccessBlockReason {
    if (snapshot.role === 'admin') {
        return null;
    }

    if (snapshot.status === 'pending') {
        return 'pending';
    }

    if (isDatePastGracePeriod(snapshot.expiresAt, now)) {
        return 'expired';
    }

    if (snapshot.role === 'student' && isDatePastGracePeriod(snapshot.coachExpiresAt, now)) {
        return 'coach_expired';
    }

    return null;
}

/**
 * Retorna a rota inicial padrão para cada perfil autenticado.
 */
export function getDefaultHomeRoute(role: UserRole): string {
    if (role === 'admin' || role === 'coach') {
        return '/coach/dashboard';
    }
    if (role === 'student') {
        return '/student/dashboard';
    }
    return '/';
}

/**
 * Define se o cache local pode liberar a interface imediatamente (Stale-While-Revalidate).
 *
 * IMPORTANTE: Se o cache local indicar que o usuário está bloqueado (expirado ou pendente),
 * NÃO devemos liberar a interface antes da revalidação online com o Supabase.
 * Caso contrário, um aluno recém-renovado/aprovado seria redirecionado com dados obsoletos
 * para /subscription-expired ou /waiting-approval antes da resposta fresca chegar.
 */
export function canUnlockImmediatelyFromCache(
    cached: AccessSnapshot | null | undefined,
    now: Date = new Date()
): boolean {
    if (!cached || !cached.role) {
        return false;
    }
    return getAccessBlockReason(cached, now) === null;
}
