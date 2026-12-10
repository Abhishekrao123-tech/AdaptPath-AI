import React from 'react';
import { Concept, WorkspaceState } from '@shared/types';
import {
  Clock,
  FileCheck2,
  GitMerge,
  Layers,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import {
  CategoryBadge,
  FileStatusBadge,
  formatMinutes,
} from './BadgeHelpers';
import { ProviderModeBadge } from './ResourceQaTab';
import { UploadPanel } from './UploadPanel';

interface OverviewTabProps {
  workspace: WorkspaceState;
  onIngestFiles: (files: File[], datasetName?: string) => Promise<void>;
  onSelectConcept: (conceptId: string) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  workspace,
  onIngestFiles,
  onSelectConcept,
}) => {
  const { ingestionStats, files, concepts, schedule } = workspace;

  const categoryCounts = {
    Foundational: concepts.filter((c) => c.category === 'Foundational').length,
    'Production-Critical': concepts.filter(
      (c) => c.category === 'Production-Critical',
    ).length,
    'On-the-Job / Deep-Dive': concepts.filter(
      (c) => c.category === 'On-the-Job / Deep-Dive',
    ).length,
  };

  const totalStructuredMins =
    schedule.initialAllocatedMinutes + schedule.ojtAllocatedMinutes;
  const initialPct =
    totalStructuredMins > 0
      ? Math.round(
          (schedule.initialAllocatedMinutes / totalStructuredMins) * 100,
        )
      : 0;
  const ojtPct = totalStructuredMins > 0 ? 100 - initialPct : 0;

  const conceptById = new Map<string, Concept>(concepts.map((c) => [c.id, c]));

  return (
    <div className="space-y-6">
      {/* KPI Metrics Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Raw Files Ingested</span>
            <FileCheck2 className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {ingestionStats.rawFilesIngested}
            </span>
            <span className="text-xs text-slate-500">
              ({ingestionStats.totalRawChunks} chunks)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total Raw Est. Hours</span>
            <Clock className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {ingestionStats.totalRawEstimatedHours}h
            </span>
            <span className="text-xs text-slate-500">unstructured</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Unique Concepts</span>
            <Layers className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-indigo-700 tabular-nums">
              {ingestionStats.uniqueConceptsExtracted}
            </span>
            <span className="text-xs text-slate-500">
              DAG nodes ({ingestionStats.structuredEstimatedHours}h)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Redundant Chunks Merged</span>
            <GitMerge className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {ingestionStats.deduplicationPercent}%
            </span>
            <span className="text-xs text-slate-500">
              ({ingestionStats.redundantChunksMerged} merged)
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs font-medium text-teal-800">
            <span>Time Saved</span>
            <TrendingDown className="h-4 w-4 text-teal-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-bold text-teal-700 tabular-nums">
              {ingestionStats.timeSavedHours}h
            </span>
            <span className="text-xs font-medium text-teal-700">
              ({ingestionStats.timeSavedPercent}% leaner)
            </span>
          </div>
        </div>
      </div>

      {/* Middle Grid: Breakdown + Upload Dropzone */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Curriculum Breakdown & Phase Allocation */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Archive Breakdown & Phase Split
              </h2>
              <p className="text-xs text-slate-500">
                {workspace.datasetName}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <ProviderModeBadge
                mode={ingestionStats.llmProvider || 'deterministic'}
              />
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                {workspace.persistenceMode === 'supabase'
                  ? 'Supabase pgvector'
                  : 'Local Store'}
              </span>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-slate-600">
            {workspace.datasetDescription}
          </p>

          {/* Phase 1 vs Phase 2 Visual Bar */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="mb-2 flex items-center justify-between text-xs font-medium">
              <span className="text-slate-700">
                Phase 1: Initial ({formatMinutes(schedule.initialAllocatedMinutes)})
              </span>
              <span className="text-slate-700">
                Phase 2: OJT ({formatMinutes(schedule.ojtAllocatedMinutes)})
              </span>
            </div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                style={{ width: `${initialPct}%` }}
                className="bg-indigo-600 transition-all duration-300"
                title={`Phase 1 Initial: ${initialPct}%`}
              />
              <div
                style={{ width: `${ojtPct}%` }}
                className="bg-teal-500 transition-all duration-300"
                title={`Phase 2 OJT: ${ojtPct}%`}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-indigo-600" />
                Foundational: <strong>{categoryCounts.Foundational}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                Production-Critical:{' '}
                <strong>{categoryCounts['Production-Critical']}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-teal-500" />
                On-the-Job / Deep-Dive:{' '}
                <strong>{categoryCounts['On-the-Job / Deep-Dive']}</strong>
              </span>
            </div>
          </div>

          {/* Quick Concept Chips */}
          <div>
            <div className="mb-2 text-xs font-medium text-slate-600">
              Extracted Concepts (click to inspect)
            </div>
            {concepts.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
                No concepts extracted yet. Upload your training files on the right to build your curriculum.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {concepts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectConcept(c.id)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-800"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        c.category === 'Foundational'
                          ? 'bg-indigo-500'
                          : c.category === 'Production-Critical'
                            ? 'bg-rose-500'
                            : 'bg-slate-400'
                      }`}
                    />
                    <span>{c.title}</span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {c.estimatedMinutes}m
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Multi-File Dropzone */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Ingest Messy Training Files
              </h2>
              <p className="text-xs text-slate-500">
                Upload raw docs, slides, transcripts, or code to build a fresh adaptive curriculum
              </p>
            </div>
            <Sparkles className="h-4 w-4 text-indigo-500" />
          </div>
          <UploadPanel onIngest={onIngestFiles} compact />
        </div>
      </div>

      {/* Deduplication Log */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Deduplication & Redundancy Consolidation Log
            </h2>
            <p className="text-xs text-slate-500">
              Overlapping sections, outdated v1 drafts, and duplicate meeting notes automatically merged into canonical concepts
            </p>
          </div>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-medium text-slate-700">
            {ingestionStats.merges.length} merges
          </span>
        </div>
        {ingestionStats.merges.length === 0 ? (
          <div className="px-5 py-6 text-center text-xs text-slate-500">
            No duplicate chunks detected across the uploaded files — every section contributed a distinct concept.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {ingestionStats.merges.map((m, idx) => {
              const target = conceptById.get(m.targetConceptId);
              return (
                <div
                  key={`${m.sourceFile}-${idx}`}
                  className="flex flex-col gap-2 px-5 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] font-medium text-slate-500">
                        {m.sourceFile}
                      </span>
                      <span className="text-slate-400">→</span>
                      <span className="font-medium text-slate-800">
                        “{m.mergedChunkTitle}”
                      </span>
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-800">
                        {Math.round(m.similarityScore * 100)}% overlap
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">{m.reason}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">Merged into</span>
                    <button
                      type="button"
                      onClick={() => onSelectConcept(m.targetConceptId)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                    >
                      <span>{m.targetConceptTitle}</span>
                      {target && <CategoryBadge category={target.category} compact />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Ingested Files Manifest */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Ingested File Manifest
            </h2>
            <p className="text-xs text-slate-500">
              Real extraction status, character volume, and section counts per source artifact
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500">
            {files.length} files
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-2.5">File Name</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Sections</th>
                <th className="px-4 py-2.5">Chars</th>
                <th className="px-4 py-2.5">Raw Est.</th>
                <th className="px-5 py-2.5">Extraction Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {files.map((f) => (
                <tr key={f.id} className="hover:bg-slate-50/80">
                  <td className="px-5 py-3 font-medium text-slate-900">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600">
                        {f.extension.replace('.', '')}
                      </span>
                      <span>{f.fileName}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <FileStatusBadge status={f.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700 tabular-nums">
                    {f.sectionCount}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700 tabular-nums">
                    {f.extractedChars.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700 tabular-nums">
                    {f.rawEstimatedMinutes}m
                  </td>
                  <td className="max-w-md truncate px-5 py-3 text-slate-500" title={f.statusMessage}>
                    {f.statusMessage}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
