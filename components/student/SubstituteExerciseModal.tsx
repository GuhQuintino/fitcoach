import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import VideoThumbnail from '../shared/VideoThumbnail';
import {
    findSimilarExercises,
    getTopMuscles,
    SimilarExerciseCandidate,
    SubstitutableExercise,
    SUBSTITUTION_REASONS
} from '../../utils/exerciseSubstitution';

interface SubstituteExerciseModalProps {
    isOpen: boolean;
    onClose: () => void;
    sourceExercise: (SubstitutableExercise & {
        hasCompletedSets?: boolean;
        substitutedFromName?: string | null;
    }) | null;
    catalog: SubstitutableExercise[];
    loadingCatalog: boolean;
    isFromCache?: boolean;
    excludeExerciseIds: string[];
    onSelectSubstitute: (replacement: SubstitutableExercise, reason: string | null) => void;
}

const getYouTubeId = (url?: string | null) => {
    if (!url) return null;
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|shorts\/)([^#&?]*).*/;
    const match = url.match(regExp);
    return match && match[2].length === 11 ? match[2] : null;
};

const renderExerciseThumb = (exercise: SubstitutableExercise) => {
    const videoUrl = exercise.video_url || '';
    const ytId = getYouTubeId(videoUrl);
    const isGif = videoUrl.toLowerCase().endsWith('.gif');

    if (isGif) {
        const cleanUrl = videoUrl.replace(/\\/g, '/');
        const normalizedUrl = cleanUrl.startsWith('http') || cleanUrl.startsWith('/') ? cleanUrl : `/${cleanUrl}`;
        return <img src={normalizedUrl} className="w-full h-full object-cover" alt="" loading="lazy" />;
    }

    if (ytId) {
        return (
            <img
                src={`https://img.youtube.com/vi/${ytId}/0.jpg`}
                className="w-full h-full object-cover"
                alt=""
                loading="lazy"
            />
        );
    }

    if (videoUrl) {
        return <VideoThumbnail src={videoUrl} alt={exercise.name} className="w-full h-full" />;
    }

    return (
        <div className="w-full h-full flex items-center justify-center text-sky-400 dark:text-sky-500">
            <span className="material-symbols-rounded text-xl" aria-hidden="true">fitness_center</span>
        </div>
    );
};

const SubstituteExerciseModal: React.FC<SubstituteExerciseModalProps> = ({
    isOpen,
    onClose,
    sourceExercise,
    catalog,
    loadingCatalog,
    isFromCache = false,
    excludeExerciseIds,
    onSelectSubstitute
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedReason, setSelectedReason] = useState<string | null>(null);
    const [pendingCandidate, setPendingCandidate] = useState<SimilarExerciseCandidate | null>(null);

    useEffect(() => {
        if (isOpen) {
            setSearchQuery('');
            setSelectedReason(null);
            setPendingCandidate(null);
        }
    }, [isOpen, sourceExercise?.id]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (pendingCandidate) {
                    setPendingCandidate(null);
                } else {
                    onClose();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose, pendingCandidate]);

    const sourceMuscles = useMemo(() => {
        if (!sourceExercise) return [];
        return getTopMuscles(sourceExercise.muscle_weights, 3);
    }, [sourceExercise]);

    const candidates = useMemo(() => {
        if (!sourceExercise) return [];
        return findSimilarExercises(sourceExercise, catalog, {
            excludeExerciseIds,
            searchQuery
        });
    }, [sourceExercise, catalog, excludeExerciseIds, searchQuery]);

    if (!isOpen || !sourceExercise) return null;

    const handleCandidateClick = (candidate: SimilarExerciseCandidate) => {
        if (sourceExercise.hasCompletedSets) {
            setPendingCandidate(candidate);
            return;
        }
        onSelectSubstitute(candidate.exercise, selectedReason);
    };

    const confirmPendingSwap = () => {
        if (!pendingCandidate) return;
        onSelectSubstitute(pendingCandidate.exercise, selectedReason);
    };

    return createPortal(
        <div
            role="dialog"
            aria-modal="true"
            aria-label={`Alterar exercício ${sourceExercise.name}`}
            className="fixed inset-0 z-[160] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-800 w-full max-w-lg max-h-[92dvh] rounded-t-[28px] sm:rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-700 flex flex-col overflow-hidden animate-slide-up"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="px-5 pt-5 pb-4 border-b border-slate-100 dark:border-slate-700/80 flex items-start justify-between gap-3 shrink-0">
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                            <span className="material-symbols-rounded text-sky-500 text-xl" aria-hidden="true">swap_horiz</span>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-white font-display">
                                Alterar exercício
                            </h3>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                            Substituindo <strong className="text-slate-700 dark:text-slate-200">{sourceExercise.name}</strong> apenas no treino de hoje
                        </p>
                        {sourceMuscles.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                                {sourceMuscles.map((m) => (
                                    <span
                                        key={m.key}
                                        className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300 border border-sky-200/60 dark:border-sky-800/40 text-[10px] font-bold"
                                    >
                                        {m.label} · {Math.round(m.weight * 100)}%
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Fechar janela de substituição"
                        className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors flex items-center justify-center shrink-0"
                    >
                        <span className="material-symbols-rounded" aria-hidden="true">close</span>
                    </button>
                </div>

                {/* Controls: Motivo Opcional + Busca */}
                <div className="px-5 py-3.5 space-y-3 border-b border-slate-100 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/30 shrink-0">
                    <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                            Motivo para o coach (opcional)
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                            {SUBSTITUTION_REASONS.map((reason) => {
                                const isActive = selectedReason === reason.id;
                                return (
                                    <button
                                        key={reason.id}
                                        type="button"
                                        onClick={() => setSelectedReason(isActive ? null : reason.id)}
                                        aria-pressed={isActive}
                                        className={`px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                                            isActive
                                                ? 'bg-sky-500 text-white border-sky-500 shadow-xs'
                                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-sky-400'
                                        }`}
                                    >
                                        {reason.label}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="relative">
                        <span
                            className="material-symbols-rounded text-slate-400 text-lg absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                        >
                            search
                        </span>
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Buscar entre exercícios similares..."
                            aria-label="Buscar entre exercícios similares"
                            className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label="Limpar busca"
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 flex items-center justify-center"
                            >
                                <span className="material-symbols-rounded text-lg" aria-hidden="true">close</span>
                            </button>
                        )}
                    </div>

                    {isFromCache && (
                        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                            <span className="material-symbols-rounded text-sm" aria-hidden="true">cloud_off</span>
                            Usando catálogo salvo no aparelho (sem conexão).
                        </p>
                    )}
                </div>

                {/* Inline Confirmation Banner when sets were already completed */}
                {pendingCandidate && (
                    <div className="mx-5 mt-3 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-700/60 shrink-0 animate-fade-in">
                        <div className="flex items-start gap-2.5">
                            <span className="material-symbols-rounded text-amber-600 dark:text-amber-400 text-xl shrink-0 mt-0.5" aria-hidden="true">
                                warning
                            </span>
                            <div className="flex-1 min-w-0">
                                <p className="text-xs font-bold text-amber-950 dark:text-amber-100 leading-relaxed">
                                    Você já concluiu séries neste exercício. Ao trocar para{' '}
                                    <span className="underline">{pendingCandidate.exercise.name}</span>, as séries marcadas deste exercício serão limpas.
                                </p>
                                <div className="flex items-center gap-2 mt-3">
                                    <button
                                        type="button"
                                        onClick={confirmPendingSwap}
                                        className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors cursor-pointer"
                                    >
                                        Confirmar troca
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPendingCandidate(null)}
                                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-bold hover:bg-amber-100/60 transition-colors cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Candidate List */}
                <div className="p-4 sm:p-5 overflow-y-auto flex-1 max-h-[52vh] space-y-2.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    {loadingCatalog ? (
                        <div className="space-y-2.5" role="status" aria-live="polite">
                            {[1, 2, 3, 4].map((n) => (
                                <div
                                    key={n}
                                    className="flex items-center gap-3 p-3 rounded-2xl border border-slate-100 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-900/40 animate-pulse"
                                >
                                    <div className="w-14 h-14 rounded-xl bg-slate-200 dark:bg-slate-700 shrink-0" />
                                    <div className="flex-1 space-y-2">
                                        <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-2/3" />
                                        <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-1/2" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : candidates.length === 0 ? (
                        <div className="py-10 px-4 text-center">
                            <span className="material-symbols-rounded text-4xl text-slate-300 dark:text-slate-600 mb-2 block" aria-hidden="true">
                                search_off
                            </span>
                            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                                {searchQuery
                                    ? `Nenhum exercício similar encontrado para "${searchQuery}".`
                                    : 'Nenhum exercício substituto com ativação muscular equivalente disponível.'}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                Apenas exercícios que preservam o estímulo muscular principal são exibidos aqui.
                            </p>
                            {searchQuery && (
                                <button
                                    type="button"
                                    onClick={() => setSearchQuery('')}
                                    className="mt-4 min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors cursor-pointer"
                                >
                                    Limpar busca
                                </button>
                            )}
                        </div>
                    ) : (
                        candidates.map((candidate) => {
                            const { exercise, similarityPct, isFallbackMatch, topMuscles } = candidate;
                            const isPending = pendingCandidate?.exercise.id === exercise.id;
                            const badgeClasses = isFallbackMatch
                                ? 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600'
                                : (similarityPct || 0) >= 85
                                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50'
                                    : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/50';

                            return (
                                <button
                                    key={exercise.id}
                                    type="button"
                                    onClick={() => handleCandidateClick(candidate)}
                                    className={`w-full text-left p-3 rounded-2xl border transition-all flex items-center gap-3 cursor-pointer active:scale-[0.99] ${
                                        isPending
                                            ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-400 dark:border-amber-600'
                                            : 'bg-white dark:bg-slate-800/90 border-slate-200/80 dark:border-slate-700 hover:border-sky-400 dark:hover:border-sky-500 hover:bg-sky-50/30 dark:hover:bg-slate-700/60'
                                    }`}
                                >
                                    <div className="w-14 h-14 rounded-xl bg-sky-50 dark:bg-sky-900/20 overflow-hidden shrink-0 border border-slate-100 dark:border-slate-700">
                                        {renderExerciseThumb(exercise)}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                                {exercise.name}
                                            </span>
                                            <span
                                                className={`px-2 py-0.5 rounded-lg border text-[10px] font-black shrink-0 tabular-nums ${badgeClasses}`}
                                            >
                                                {isFallbackMatch ? 'Mesmo grupo' : `${similarityPct}% similar`}
                                            </span>
                                        </div>
                                        {topMuscles.length > 0 && (
                                            <div className="flex flex-wrap gap-1 mt-1.5">
                                                {topMuscles.map((m) => (
                                                    <span
                                                        key={m.key}
                                                        className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700/70 text-[10px] font-semibold text-slate-600 dark:text-slate-300"
                                                    >
                                                        {m.label}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <span className="material-symbols-rounded text-slate-300 dark:text-slate-500 text-xl shrink-0" aria-hidden="true">
                                        chevron_right
                                    </span>
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        </div>,
        document.body
    );
};

export default SubstituteExerciseModal;
