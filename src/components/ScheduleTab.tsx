import React from 'react';
import {
  Concept,
  ScheduledConceptItem,
  TimeConstraints,
  TrainingSchedule,
} from '@shared/types';
import {
  ArrowRightCircle,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Pin,
  PinOff,
  Play,
} from 'lucide-react';
import { CategoryBadge, formatMinutes, MasteryBadge } from './BadgeHelpers';

interface ScheduleTabProps {
  concepts: Concept[];
  schedule: TrainingSchedule;
  constraints: TimeConstraints;
  onSelectConcept: (conceptId: string) => void;
  onTogglePin: (conceptId: string) => void;
  onAdjustWeekCapacity: (weekNumber: number, nextHours: number) => void;
  onSimulateNextWeek: () => void;
  isSimulating: boolean;
}

export const ScheduleTab: React.FC<ScheduleTabProps> = ({
  concepts,
  schedule,
  constraints,
  onSelectConcept,
  onTogglePin,
  onAdjustWeekCapacity,
  onSimulateNextWeek,
  isSimulating,
}) => {
  const conceptById = new Map(concepts.map((c) => [c.id, c]));
  const pinnedSet = new Set(constraints.pinnedConceptIds);

  const renderConceptCard = (item: ScheduledConceptItem) => {
    const concept = conceptById.get(item.conceptId);
    if (!concept) return null;
    const isPinned = pinnedSet.has(item.conceptId);

    return (
      <div
        key={item.conceptId}
        onClick={() => onSelectConcept(item.conceptId)}
        className="group cursor-pointer rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition hover:border-indigo-300 hover:shadow"
      >
        <div className="mb-1.5 flex items-start justify-between gap-2">
          <CategoryBadge category={item.category} compact />
          <div className="flex items-center gap-1">
            <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
              {item.estimatedMinutes}m
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePin(item.conceptId);
              }}
              title={
                isPinned
                  ? 'Unpin from Phase 1 priority'
                  : 'Pin to prioritize into Phase 1 Initial Onboarding'
              }
              className={`rounded p-1 transition ${
                isPinned
                  ? 'bg-indigo-50 text-indigo-600'
                  : 'text-slate-300 opacity-0 hover:bg-slate-100 hover:text-slate-600 group-hover:opacity-100'
              }`}
            >
              {isPinned ? (
                <PinOff className="h-3.5 w-3.5" />
              ) : (
                <Pin className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <h4 className="text-xs font-semibold leading-snug text-slate-900 group-hover:text-indigo-700">
          {item.title}
        </h4>

        {item.deferralReason && (
          <div className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
            <ArrowRightCircle className="h-3 w-3 shrink-0" />
            {item.deferralReason}
          </div>
        )}

        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2">
          <MasteryBadge status={concept.spacedRepetition.masteryStatus} />
          <span className="text-[10px] text-slate-400">
            {concept.prerequisites.length > 0
              ? `${concept.prerequisites.length} prereq${concept.prerequisites.length > 1 ? 's' : ''}`
              : 'Root'}
          </span>
        </div>
      </div>
    );
  };

  const hasRemainingInitialWeeks = schedule.initialWeeks.some(
    (w) => !w.completed,
  );

  return (
    <div className="space-y-8">
      {/* Phase 1: Initial Onboarding */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 items-center rounded-md bg-indigo-600 px-2 text-[11px] font-semibold uppercase tracking-wide text-white">
                Phase 1
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Initial Onboarding Window ({schedule.initialWeeks.length}{' '}
                {schedule.initialWeeks.length === 1 ? 'Week' : 'Weeks'})
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Topologically ordered Foundational & Production-Critical modules packed within weekly study limits
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-800">
              {schedule.initialWeeks.reduce((s, w) => s + w.items.length, 0)} concepts ·{' '}
              {formatMinutes(schedule.initialAllocatedMinutes)} /{' '}
              {formatMinutes(schedule.initialCapacityMinutes)}
            </span>
            <button
              type="button"
              disabled={isSimulating || !hasRemainingInitialWeeks}
              onClick={onSimulateNextWeek}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition hover:bg-teal-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {hasRemainingInitialWeeks
                ? 'Simulate Next Week Completion (+7d)'
                : 'All Phase 1 Weeks Completed'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {schedule.initialWeeks.map((wk) => {
            const capHours = Math.round((wk.capacityMinutes / 60) * 10) / 10;
            const allocHours = Math.round((wk.allocatedMinutes / 60) * 10) / 10;
            const barColor = wk.overloaded
              ? 'bg-rose-500'
              : wk.utilizationPercent >= 85
                ? 'bg-indigo-600'
                : 'bg-teal-500';

            return (
              <div
                key={wk.weekNumber}
                className={`flex flex-col rounded-xl border ${
                  wk.completed
                    ? 'border-teal-200 bg-teal-50/30'
                    : 'border-slate-200 bg-slate-50/70'
                } p-3.5`}
              >
                <div className="mb-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {wk.label}
                      </span>
                      {wk.completed && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                          <CheckCircle2 className="h-3 w-3" />
                          Completed
                        </span>
                      )}
                    </div>

                    {/* Inline capacity adjuster */}
                    <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          onAdjustWeekCapacity(wk.weekNumber, capHours - 2)
                        }
                        className="px-1 font-semibold text-slate-500 hover:text-indigo-700"
                        title="Reduce week capacity by 2h"
                      >
                        −
                      </button>
                      <span className="font-mono font-medium text-slate-700 tabular-nums">
                        {allocHours}h / {capHours}h
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onAdjustWeekCapacity(wk.weekNumber, capHours + 2)
                        }
                        className="px-1 font-semibold text-slate-500 hover:text-indigo-700"
                        title="Increase week capacity by 2h"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Utilization bar */}
                  <div className="space-y-1">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        style={{
                          width: `${Math.min(100, wk.utilizationPercent)}%`,
                        }}
                        className={`h-full transition-all duration-300 ${barColor}`}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>{wk.items.length} concepts</span>
                      <span
                        className={`font-mono tabular-nums ${
                          wk.overloaded ? 'font-semibold text-rose-600' : ''
                        }`}
                      >
                        {wk.overloaded
                          ? `Over by ${formatMinutes(wk.allocatedMinutes - wk.capacityMinutes)}`
                          : `${formatMinutes(Math.max(0, wk.capacityMinutes - wk.allocatedMinutes))} free · ${wk.utilizationPercent}%`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex-1 space-y-2.5">
                  {wk.items.length === 0 ? (
                    <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white/60 text-xs text-slate-400">
                      No concepts fit in this week&apos;s budget
                    </div>
                  ) : (
                    wk.items.map(renderConceptCard)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Phase 2: Ongoing On-the-Job (OJT) */}
      <section className="space-y-3 border-t border-slate-200 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 items-center rounded-md bg-teal-700 px-2 text-[11px] font-semibold uppercase tracking-wide text-white">
                Phase 2 · OJT
              </span>
              <h2 className="text-base font-semibold text-slate-900">
                Ongoing On-the-Job Learning ({schedule.ojtWeeks.length}{' '}
                {schedule.ojtWeeks.length === 1 ? 'Week' : 'Weeks'} @{' '}
                {constraints.ojtHoursPerWeek}h/wk)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Deep-dive optimizations and concepts deferred by time constraints—scheduled without breaking prerequisite chains
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600">
            <CalendarCheck2 className="h-3.5 w-3.5 text-teal-600" />
            <span>
              Total OJT Load:{' '}
              <strong className="font-mono text-slate-900">
                {formatMinutes(schedule.ojtAllocatedMinutes)}
              </strong>
            </span>
          </div>
        </div>

        {schedule.ojtWeeks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
            All extracted concepts fit inside Phase 1 Initial Onboarding! Lower the initial study budget or add more archives to observe dynamic OJT deferral.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {schedule.ojtWeeks.map((wk) => {
              const capHours = Math.round((wk.capacityMinutes / 60) * 10) / 10;
              const allocHours =
                Math.round((wk.allocatedMinutes / 60) * 10) / 10;
              return (
                <div
                  key={wk.weekNumber}
                  className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
                >
                  <div className="mb-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-900">
                        {wk.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[11px] font-medium tabular-nums ${
                          wk.overloaded ? 'text-rose-600' : 'text-slate-600'
                        }`}
                      >
                        <Clock className="h-3 w-3" />
                        {allocHours}h / {capHours}h
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        style={{
                          width: `${Math.min(100, wk.utilizationPercent)}%`,
                        }}
                        className={`h-full transition-all duration-300 ${
                          wk.overloaded ? 'bg-amber-500' : 'bg-teal-500'
                        }`}
                      />
                    </div>
                  </div>
                  <div className="flex-1 space-y-2.5">
                    {wk.items.map(renderConceptCard)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
