import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import {
    getAccessBlockReason,
    canUnlockImmediatelyFromCache,
    isDatePastGracePeriod,
    getDefaultHomeRoute
} from '../../utils/accessControl';
import SubscriptionExpired from '../../pages/SubscriptionExpired';
import WaitingApproval from '../../pages/WaitingApproval';

const mockSignOut = vi.fn();
const mockRefreshProfile = vi.fn();

let mockAuthState: {
    role: 'admin' | 'coach' | 'student' | null;
    status: string | null;
    expiresAt: string | null;
    coachExpiresAt: string | null;
    loading: boolean;
    user: { id: string; user_metadata?: Record<string, any> } | null;
} = {
    role: 'student',
    status: 'active',
    expiresAt: null,
    coachExpiresAt: null,
    loading: false,
    user: { id: '91057924-0182-452c-bab8-65e044f2c967', user_metadata: { full_name: 'Tainan' } }
};

vi.mock('../../contexts/AuthContext', () => ({
    useAuth: () => ({
        ...mockAuthState,
        signOut: mockSignOut,
        refreshProfile: mockRefreshProfile
    })
}));

vi.mock('../../lib/supabaseClient', () => ({
    supabase: {
        from: vi.fn(() => ({
            select: vi.fn(() => ({
                eq: vi.fn(() => ({
                    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
                }))
            }))
        })),
        channel: vi.fn(() => ({
            on: vi.fn().mockReturnThis(),
            subscribe: vi.fn().mockReturnThis()
        })),
        removeChannel: vi.fn()
    }
}));

vi.mock('react-hot-toast', () => ({
    default: Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn()
    })
}));

describe('REGRESSION TEST: Bloqueio indevido por cache expirado e fuga da tela /subscription-expired', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockAuthState = {
            role: 'student',
            status: 'active',
            expiresAt: '2027-01-16T23:59:59.000Z',
            coachExpiresAt: '2027-12-31T23:59:59.000Z',
            loading: false,
            user: { id: '91057924-0182-452c-bab8-65e044f2c967', user_metadata: { full_name: 'Tainan' } }
        };
    });

    describe('1. Regras canônicas de acesso e cache SWR (utils/accessControl)', () => {
        const nowDec22 = new Date('2026-12-22T18:23:00.000Z'); // 22/12/2026 15:23 BRT

        it('REGRESSÃO (Caso Tainan): aluno com vencimento em 16/01/2027 em 22/12/2026 não deve ser bloqueado', () => {
            const reason = getAccessBlockReason(
                {
                    role: 'student',
                    status: 'active',
                    expiresAt: '2027-01-16T23:59:59.000Z',
                    coachExpiresAt: '2027-12-31T23:59:59.000Z'
                },
                nowDec22
            );

            expect(reason).toBeNull();
        });

        it('REGRESSÃO: cache local com data expirada antiga NÃO pode liberar roteamento antes da validação online', () => {
            const staleExpiredCache = {
                role: 'student' as const,
                status: 'active',
                expiresAt: '2026-12-16T23:59:59.000Z', // Vencido antes da renovação
                coachExpiresAt: '2027-12-31T23:59:59.000Z'
            };

            expect(canUnlockImmediatelyFromCache(staleExpiredCache, nowDec22)).toBe(false);
        });

        it('REGRESSÃO: cache local com status pending ou coach expirado NÃO pode liberar roteamento antes da validação online', () => {
            expect(
                canUnlockImmediatelyFromCache(
                    {
                        role: 'student',
                        status: 'pending',
                        expiresAt: '2027-01-16T23:59:59.000Z',
                        coachExpiresAt: null
                    },
                    nowDec22
                )
            ).toBe(false);

            expect(
                canUnlockImmediatelyFromCache(
                    {
                        role: 'student',
                        status: 'active',
                        expiresAt: '2027-01-16T23:59:59.000Z',
                        coachExpiresAt: '2026-12-01T23:59:59.000Z'
                    },
                    nowDec22
                )
            ).toBe(false);
        });

        it('deve manter abertura instantânea offline (SWR) quando o cache local indicar acesso válido', () => {
            const activeCache = {
                role: 'student' as const,
                status: 'active',
                expiresAt: '2027-01-16T23:59:59.000Z',
                coachExpiresAt: '2027-12-31T23:59:59.000Z'
            };

            expect(canUnlockImmediatelyFromCache(activeCache, nowDec22)).toBe(true);
        });

        it('respeita a tolerância de 1 dia após o vencimento antes de bloquear', () => {
            const expiredHalfDayAgo = '2026-12-22T06:00:00.000Z';
            const expiredOverOneDayAgo = '2026-12-21T12:00:00.000Z';

            expect(isDatePastGracePeriod(expiredHalfDayAgo, nowDec22)).toBe(false);
            expect(isDatePastGracePeriod(expiredOverOneDayAgo, nowDec22)).toBe(true);
        });

        it('nunca bloqueia admin mesmo com data vencida ou status pending', () => {
            expect(
                getAccessBlockReason(
                    {
                        role: 'admin',
                        status: 'pending',
                        expiresAt: '2020-01-01T00:00:00.000Z',
                        coachExpiresAt: '2020-01-01T00:00:00.000Z'
                    },
                    nowDec22
                )
            ).toBeNull();
            expect(getDefaultHomeRoute('admin')).toBe('/coach/dashboard');
            expect(getDefaultHomeRoute('coach')).toBe('/coach/dashboard');
            expect(getDefaultHomeRoute('student')).toBe('/student/dashboard');
        });
    });

    describe('2. Guarda automática das telas /subscription-expired e /waiting-approval', () => {
        it('REGRESSÃO (Caso Tainan): aluno com acesso válido (futuro) em /subscription-expired é redirecionado ao dashboard e nunca vê "Seu Acesso Expirou"', () => {
            const futureDate = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString();
            mockAuthState = {
                role: 'student',
                status: 'active',
                expiresAt: futureDate,
                coachExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
                loading: false,
                user: { id: '91057924-0182-452c-bab8-65e044f2c967' }
            };

            const html = renderToStaticMarkup(
                <MemoryRouter initialEntries={['/subscription-expired']}>
                    <Routes>
                        <Route path="/subscription-expired" element={<SubscriptionExpired />} />
                        <Route path="/student/dashboard" element={<div>STUDENT_DASHBOARD_OK</div>} />
                    </Routes>
                </MemoryRouter>
            );

            expect(html).not.toContain('Seu Acesso Expirou');
        });

        it('deve exibir tela de acesso expirado e botão "Já renovei? Verificar acesso" quando o plano realmente venceu', () => {
            const pastDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
            mockAuthState = {
                role: 'student',
                status: 'active',
                expiresAt: pastDate,
                coachExpiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
                loading: false,
                user: { id: '91057924-0182-452c-bab8-65e044f2c967' }
            };

            const html = renderToStaticMarkup(
                <MemoryRouter initialEntries={['/subscription-expired']}>
                    <Routes>
                        <Route path="/subscription-expired" element={<SubscriptionExpired />} />
                    </Routes>
                </MemoryRouter>
            );

            expect(html).toContain('Seu Acesso Expirou');
            expect(html).toContain('Já renovei? Verificar acesso');
            expect(html).toContain('Renovar pelo Site (Liberação Imediata)');
        });

        it('deve identificar bloqueio do coach mesmo após reload sem location.state', () => {
            mockAuthState = {
                role: 'student',
                status: 'active',
                expiresAt: new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString(),
                coachExpiresAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
                loading: false,
                user: { id: '91057924-0182-452c-bab8-65e044f2c967' }
            };

            const html = renderToStaticMarkup(
                <MemoryRouter initialEntries={['/subscription-expired']}>
                    <Routes>
                        <Route path="/subscription-expired" element={<SubscriptionExpired />} />
                    </Routes>
                </MemoryRouter>
            );

            expect(html).toContain('Acesso do Coach Suspenso');
            expect(html).not.toContain('Renovar pelo Site');
        });

        it('REGRESSÃO: aluno já aprovado em /waiting-approval não fica preso na tela "Conta em Análise"', () => {
            mockAuthState = {
                role: 'student',
                status: 'active',
                expiresAt: new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString(),
                coachExpiresAt: null,
                loading: false,
                user: { id: '91057924-0182-452c-bab8-65e044f2c967', user_metadata: { full_name: 'Tainan' } }
            };

            const html = renderToStaticMarkup(
                <MemoryRouter initialEntries={['/waiting-approval']}>
                    <Routes>
                        <Route path="/waiting-approval" element={<WaitingApproval />} />
                        <Route path="/student/dashboard" element={<div>STUDENT_DASHBOARD_OK</div>} />
                    </Routes>
                </MemoryRouter>
            );

            expect(html).not.toContain('Conta em Análise');
        });
    });
});
