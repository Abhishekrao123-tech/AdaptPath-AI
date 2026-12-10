import React from 'react';
import {
  Concept,
  ReviewRating,
  ScheduledConceptItem,
  TrainingSchedule,
} from '@shared/types';
import {
  ArrowRight,
  Code2,
  FileText,
  GitMerge,
  HelpCircle,
  Pin,
  PinOff,
  X,
} from 'lucide-react';
import { CategoryBadge, formatMinutes, MasteryBadge } from './BadgeHelpers';

interface ConceptInspectorDrawerProps {
  concept: Concept | null;
  allConcepts: Concept[];
  schedule: TrainingSchedule;
  isPinned: boolean;
  onClose: () => void;
  onSelectConcept: (id: string) => void;
  onTogglePin: (id: string) => void;
  onOpenAssessment: (id: string, mode: 'exercise' | 'quiz') => void;
  onLogReview: (id: string, rating: ReviewRating) => Promise<void>;
}

export const ConceptInspectorDrawer: React.FC<ConceptInspectorDrawerProps> = ({
  concept,
  allConcepts,
  schedule,
  isPinned,
  onClose,
  onSelectConcept,
  onTogglePin,
  onOpenAssessment,
  onLogReview,
}) => {
  if (!concept) return null;

  const byId = new Map(allConcepts.map((c) => [c.id, c]));
  const prereqs = concept.prerequisites
    .map((id) => byId.get(id))
    .filter(Boolean) as Concept[];
  const dependents = allConcepts.filter((c) =>
    c.prerequisites.includes(concept.id),
  );

  let schedulePlacement: ScheduledConceptItem | null = null;
  for (const wk of [...schedule.initialWeeks, ...schedule.ojtWeeks]) {
    const found = wk.items.find((i) => i.conceptId === concept.id);
    if (found) {
      schedulePlacement = found;
      break;
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-[1px]">
      <div
        className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CategoryBadge category={concept.category} />
              <MasteryBadge status={concept.spacedRepetition.masteryStatus} />
              {schedulePlacement && (
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    schedulePlacement.phase === 'initial'
                      ? 'bg-indigo-600 text-white'
                      : 'border border-teal-200 bg-teal-50 text-teal-800'
                  }`}
                >
                  {schedulePlacement.phase === 'initial'
                    ? `Phase 1 · Week ${schedulePlacement.weekNumber}`
                    : `Phase 2 · OJT Week ${schedulePlacement.weekNumber}`}
                </span>
              )}
            </div>
            <h2 className="text-base font-bold text-slate-900">
              {concept.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Meta & Pin control */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-4">
              <div>
                <span className="text-slate-500">Est. Study: </span>
                <strong className="font-mono text-slate-900">
                  {formatMinutes(concept.estimatedMinutes)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">Next Review: </span>
                <strong className="font-mono text-slate-900">
                  {concept.spacedRepetition.nextReviewDate}
                </strong>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onTogglePin(concept.id)}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
                isPinned
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isPinned ? (
                <>
                  <PinOff className="h-3 w-3" /> Pinned to Phase 1
                </>
              ) : (
                <>
                  <Pin className="h-3 w-3" /> Pin to Phase 1
                </>
              )}
            </button>
          </div>

          {/* Summary */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Concept Summary
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
              {concept.summary}
            </p>
            {concept.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {concept.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] text-slate-600"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Dependencies */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Prerequisites ({prereqs.length})
              </div>
              {prereqs.length === 0 ? (
                <div className="text-xs text-slate-400">
                  Root concept (no prerequisites)
                </div>
              ) : (
                <div className="space-y-1.5">
                  {prereqs.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSelectConcept(p.id)}
                      className="flex w-full items-center justify-between rounded border border-slate-200 bg-slate-50 px-2 py-1 text-left text-xs font-medium text-indigo-700 hover:border-indigo-300 hover:bg-indigo-50"
                    >
                      <span className="truncate">{p.title}</span>
                      <ArrowRight className="h-3 w-3 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-200 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Unlocks Downstream ({dependents.length})
              </div>
              {dependents.length === 0 ? (
                <div className="text-xs text-slate-400">
                  Leaf / terminal module
                </div>
              ) : (
                <div className="space-y-1.5">
                  {dependents.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onSelectConcept(d.id)}
                      className="flex w-full items-center justify-between rounded border border-slate-200 bg-slate-50 px-2 py-1 text-left text-xs font-medium text-teal-700 hover:border-teal-300 hover:bg-teal-50"
                    >
                      <span className="truncate">{d.title}</span>
                      <ArrowRight className="h-3 w-3 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Source Citations & Merged Notes */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Source Citations & Deduplicated Merges (
              {concept.sourceCitations.length})
            </h3>
            <div className="space-y-2.5">
              {concept.sourceCitations.map((cit, i) => (
                <div
                  key={i}
                  className={`rounded-lg border p-3 text-xs ${
                    cit.isDeduplicatedMerge
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-slate-200 bg-slate-50/50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-slate-800">
                      <FileText className="h-3.5 w-3.5 text-slate-500" />
                      <span>{cit.fileName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-indigo-700">{cit.reference}</span>
                    </div>
                    {cit.isDeduplicatedMerge && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        <GitMerge className="h-3 w-3" />
                        Merged Duplicate
                      </span>
                    )}
                  </div>
                  {cit.mergedNote && (
                    <div className="mt-1 text-[11px] font-medium text-amber-800">
                      {cit.mergedNote}
                    </div>
                  )}
                  <p className="mt-1.5 line-clamp-3 font-mono text-[11px] leading-relaxed text-slate-600">
                    {cit.snippet}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Quick SM-2 Recall */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">
                Quick Spaced Repetition Rating
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                EF {concept.spacedRepetition.easeFactor.toFixed(2)} ·{' '}
                {concept.spacedRepetition.intervalDays}d
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['again', 'Again'],
                  ['hard', 'Hard'],
                  ['good', 'Good'],
                  ['easy', 'Easy'],
                ] as const
              ).map(([rating, label]) => (
                <button
                  key={rating}
                  type="button"
                  onClick={() => onLogReview(concept.id, rating)}
                  className="rounded-md border border-slate-200 bg-white py-1.5 text-xs font-medium text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={() => onOpenAssessment(concept.id, 'exercise')}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            <Code2 className="h-3.5 w-3.5 text-indigo-600" />
            Hands-On Exercise
          </button>
          <button
            type="button"
            onClick={() => onOpenAssessment(concept.id, 'quiz')}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Take Concept Quiz
          </button>
        </div>
      </div>
    </div>
  );
};
