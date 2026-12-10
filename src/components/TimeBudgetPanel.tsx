import React, { useState } from 'react';
import { TimeConstraints, TrainingSchedule } from '@shared/types';
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Info,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { formatMinutes } from './BadgeHelpers';

interface TimeBudgetPanelProps {
  constraints: TimeConstraints;
  schedule: TrainingSchedule;
  isUpdating: boolean;
  onUpdate: (patch: Partial<TimeConstraints>) => void;
}

export const TimeBudgetPanel: React.FC<TimeBudgetPanelProps> = ({
  constraints,
  schedule,
  isUpdating,
  onUpdate,
}) => {
  const [showWeekOverrides, setShowWeekOverrides] = useState(false);

  const hasOverrides =
    Object.keys(constraints.weekCapacityOverrides || {}).length > 0;

  const handleWeekOverride = (weekNumber: number, nextHours: number) => {
    const clamped = Math.max(0, Math.min(40, nextHours));
    const nextOverrides = {
      ...constraints.weekCapacityOverrides,
      [weekNumber]: clamped,
    };
    onUpdate({ weekCapacityOverrides: nextOverrides });
  };

  const clearOverrides = () => {
    onUpdate({ weekCapacityOverrides: {} });
  };

  const hasConcepts = schedule.topologicalOrder.length > 0;
  const readinessColor = !hasConcepts
    ? 'text-slate-600 bg-white border-slate-200'
    : schedule.readinessScore >= 85
      ? 'text-teal-700 bg-teal-50 border-teal-200'
      : schedule.readinessScore >= 60
        ? 'text-amber-800 bg-amber-50 border-amber-200'
        : 'text-rose-700 bg-rose-50 border-rose-200';

  return (
    <section className="border-b border-slate-200 bg-white">
      <div className="mx-auto max-w-[1440px] px-4 py-3 sm:px-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Sliders Group */}
          <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-3">
            {/* Initial Weeks */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">
                  Initial Onboarding Window
                </span>
                <span className="font-mono font-semibold text-indigo-700 tabular-nums">
                  {constraints.initialWeeks}{' '}
                  {constraints.initialWeeks === 1 ? 'Week' : 'Weeks'}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={8}
                step={1}
                value={constraints.initialWeeks}
                onChange={(e) =>
                  onUpdate({ initialWeeks: Number(e.target.value) })
                }
                aria-label="Initial Onboarding Window Weeks"
                className="adapt-slider w-full"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                <span>1w</span>
                <span>4w</span>
                <span>8w</span>
              </div>
            </div>

            {/* Initial Hours/Week */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">
                  Initial Study Capacity
                </span>
                <span className="font-mono font-semibold text-indigo-700 tabular-nums">
                  {constraints.initialHoursPerWeek} hrs/wk
                </span>
              </div>
              <input
                type="range"
                min={3}
                max={40}
                step={1}
                value={constraints.initialHoursPerWeek}
                onChange={(e) =>
                  onUpdate({ initialHoursPerWeek: Number(e.target.value) })
                }
                aria-label="Initial Study Hours per Week"
                className="adapt-slider w-full"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                <span>3h</span>
                <span>20h</span>
                <span>40h</span>
              </div>
            </div>

            {/* OJT Hours/Week */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600">
                  Ongoing On-the-Job (OJT)
                </span>
                <span className="font-mono font-semibold text-teal-700 tabular-nums">
                  {constraints.ojtHoursPerWeek} hrs/wk
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={15}
                step={1}
                value={constraints.ojtHoursPerWeek}
                onChange={(e) =>
                  onUpdate({ ojtHoursPerWeek: Number(e.target.value) })
                }
                aria-label="Ongoing OJT Hours per Week"
                className="adapt-slider w-full"
              />
              <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                <span>1h</span>
                <span>8h</span>
                <span>15h</span>
              </div>
            </div>
          </div>

          {/* Live Summary & Week Override Toggle */}
          <div className="flex flex-wrap items-center gap-2.5 lg:pl-3">
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                  Phase 1 Load
                </div>
                <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {formatMinutes(schedule.initialAllocatedMinutes)} /{' '}
                  {formatMinutes(schedule.initialCapacityMinutes)}
                </div>
              </div>
              <div className="h-6 w-px bg-slate-200" />
              <div>
                <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                  Critical Path
                </div>
                <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {formatMinutes(schedule.criticalPathMinutes)}
                </div>
              </div>
              <div className="h-6 w-px bg-slate-200" />
              <div
                className={`rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${readinessColor}`}
              >
                {hasConcepts ? `${schedule.readinessScore}% Ready` : 'No Archive'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowWeekOverrides((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                showWeekOverrides || hasOverrides
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Week Overrides
              {hasOverrides && (
                <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] text-white">
                  {Object.keys(constraints.weekCapacityOverrides).length}
                </span>
              )}
              {showWeekOverrides ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Expandable Week-by-Week Capacity Overrides */}
        {showWeekOverrides && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <CalendarClock className="h-4 w-4 text-indigo-600" />
                <span>
                  Per-Week Capacity Override (adjust individual weeks for sprints, PTO, or onboarding spikes)
                </span>
                {isUpdating && (
                  <span className="text-[11px] text-indigo-600">
                    Re-planning...
                  </span>
                )}
              </div>
              {hasOverrides && (
                <button
                  type="button"
                  onClick={clearOverrides}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-indigo-700"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset all week overrides
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {schedule.initialWeeks.map((wk) => {
                const isOverridden =
                  constraints.weekCapacityOverrides[wk.weekNumber] !== undefined;
                const currentHours = Math.round((wk.capacityMinutes / 60) * 10) / 10;
                return (
                  <div
                    key={wk.weekNumber}
                    className={`rounded-md border p-2 ${
                      isOverridden
                        ? 'border-indigo-300 bg-indigo-50/60'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
                      <span>{wk.label}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {wk.utilizationPercent}% used
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleWeekOverride(wk.weekNumber, currentHours - 2)
                        }
                        className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        title="Decrease by 2h"
                      >
                        -
                      </button>
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {currentHours}h
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleWeekOverride(wk.weekNumber, currentHours + 2)
                        }
                        className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        title="Increase by 2h"
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Schedule Warnings */}
        {schedule.warnings.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {schedule.warnings.map((w) => {
              const style =
                w.severity === 'critical'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : w.severity === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-slate-50 text-slate-700';
              return (
                <div
                  key={w.id}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${style}`}
                >
                  {w.severity === 'info' ? (
                    <Info className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="font-semibold">{w.title}:</span>
                  <span>{w.message}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
