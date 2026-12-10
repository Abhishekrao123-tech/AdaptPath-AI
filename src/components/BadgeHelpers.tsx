import React from 'react';
import {
  ConceptCategory,
  IngestedFileManifest,
  MasteryStatus,
} from '@shared/types';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Layers,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';

export function formatMinutes(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export const CategoryBadge: React.FC<{
  category: ConceptCategory;
  compact?: boolean;
}> = ({ category, compact }) => {
  if (category === 'Foundational') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
        <Layers className="h-3 w-3 shrink-0" />
        {compact ? 'Foundational' : 'Foundational'}
      </span>
    );
  }
  if (category === 'Production-Critical') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
        <ShieldAlert className="h-3 w-3 shrink-0" />
        {compact ? 'Prod-Critical' : 'Production-Critical'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
      <Sparkles className="h-3 w-3 shrink-0 text-slate-500" />
      {compact ? 'Deferred / OJT' : 'On-the-Job / Deep-Dive'}
    </span>
  );
};

export const MasteryBadge: React.FC<{ status: MasteryStatus }> = ({ status }) => {
  switch (status) {
    case 'Mastered':
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700">
          <CheckCircle2 className="h-3 w-3" />
          Mastered
        </span>
      );
    case 'Due for Review':
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
          <Clock className="h-3 w-3" />
          Due for Review
        </span>
      );
    case 'In Progress':
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
          <Clock className="h-3 w-3" />
          In Progress
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-500">
          Not Started
        </span>
      );
  }
};

export const FileStatusBadge: React.FC<{
  status: IngestedFileManifest['status'];
}> = ({ status }) => {
  if (status === 'parsed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-700 ring-1 ring-inset ring-teal-600/20">
        <CheckCircle2 className="h-3 w-3" />
        Parsed
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20">
        <AlertCircle className="h-3 w-3" />
        Partial
      </span>
    );
  }
  if (status === 'empty') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-500/20">
        Empty
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 ring-1 ring-inset ring-rose-600/20">
      <AlertCircle className="h-3 w-3" />
      Error
    </span>
  );
};
