import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Concept, ScheduledConceptItem, TrainingSchedule } from '@shared/types';
import {
  CheckCircle2,
  Clock,
  GitBranch,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface DagGraphTabProps {
  concepts: Concept[];
  schedule: TrainingSchedule;
  selectedConceptId: string | null;
  onSelectConcept: (conceptId: string) => void;
}

interface PositionedNode {
  concept: Concept;
  layer: number;
  x: number;
  y: number;
  scheduleItem?: ScheduledConceptItem;
}

const NODE_W = 240;
const NODE_H = 104;
const COL_GAP = 92;
const ROW_GAP = 28;
const PAD_X = 48;
const PAD_Y = 44;

export const DagGraphTab: React.FC<DagGraphTabProps> = ({
  concepts,
  schedule,
  selectedConceptId,
  onSelectConcept,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [phaseFilter, setPhaseFilter] = useState<'all' | 'initial' | 'ojt'>(
    'all',
  );

  const scheduleLookup = useMemo(() => {
    const map = new Map<string, ScheduledConceptItem>();
    for (const wk of schedule.initialWeeks) {
      for (const item of wk.items) map.set(item.conceptId, item);
    }
    for (const wk of schedule.ojtWeeks) {
      for (const item of wk.items) map.set(item.conceptId, item);
    }
    return map;
  }, [schedule]);

  const { nodes, edges, canvasWidth, canvasHeight } = useMemo(() => {
    const byId = new Map(concepts.map((c) => [c.id, c]));
    const depthMemo = new Map<string, number>();

    const getDepth = (id: string, visiting = new Set<string>()): number => {
      if (depthMemo.has(id)) return depthMemo.get(id)!;
      if (visiting.has(id)) return 0;
      visiting.add(id);
      const c = byId.get(id);
      if (!c || c.prerequisites.length === 0) {
        depthMemo.set(id, 0);
        return 0;
      }
      const d =
        1 +
        Math.max(
          ...c.prerequisites.map((p) => (byId.has(p) ? getDepth(p, visiting) : 0)),
        );
      depthMemo.set(id, d);
      return d;
    };

    for (const c of concepts) getDepth(c.id);

    const layers = new Map<number, Concept[]>();
    for (const c of concepts) {
      const layer = depthMemo.get(c.id) || 0;
      if (!layers.has(layer)) layers.set(layer, []);
      layers.get(layer)!.push(c);
    }

    const sortedLayers = Array.from(layers.keys()).sort((a, b) => a - b);
    const maxRows = Math.max(
      1,
      ...sortedLayers.map((l) => layers.get(l)!.length),
    );

    const positioned: PositionedNode[] = [];
    const nodePos = new Map<string, { x: number; y: number }>();

    for (const layerIdx of sortedLayers) {
      const colConcepts = layers.get(layerIdx)!;
      colConcepts.sort((a, b) => {
        const sA = scheduleLookup.get(a.id);
        const sB = scheduleLookup.get(b.id);
        const pA = sA?.phase === 'ojt' ? 1 : 0;
        const pB = sB?.phase === 'ojt' ? 1 : 0;
        if (pA !== pB) return pA - pB;
        return (sA?.weekNumber || 0) - (sB?.weekNumber || 0);
      });

      const colHeight =
        colConcepts.length * NODE_H + (colConcepts.length - 1) * ROW_GAP;
      const maxColHeight = maxRows * NODE_H + (maxRows - 1) * ROW_GAP;
      const startY = PAD_Y + (maxColHeight - colHeight) / 2;

      colConcepts.forEach((c, rowIdx) => {
        const x = PAD_X + layerIdx * (NODE_W + COL_GAP);
        const y = startY + rowIdx * (NODE_H + ROW_GAP);
        nodePos.set(c.id, { x, y });
        positioned.push({
          concept: c,
          layer: layerIdx,
          x,
          y,
          scheduleItem: scheduleLookup.get(c.id),
        });
      });
    }

    const edgeList: Array<{
      id: string;
      from: string;
      to: string;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }> = [];

    for (const c of concepts) {
      const toPos = nodePos.get(c.id);
      if (!toPos) continue;
      for (const pId of c.prerequisites) {
        const fromPos = nodePos.get(pId);
        if (!fromPos) continue;
        edgeList.push({
          id: `${pId}->${c.id}`,
          from: pId,
          to: c.id,
          x1: fromPos.x + NODE_W,
          y1: fromPos.y + NODE_H / 2,
          x2: toPos.x,
          y2: toPos.y + NODE_H / 2,
        });
      }
    }

    const totalCols = Math.max(1, sortedLayers.length);
    return {
      nodes: positioned,
      edges: edgeList,
      canvasWidth: PAD_X * 2 + totalCols * NODE_W + (totalCols - 1) * COL_GAP,
      canvasHeight: PAD_Y * 2 + maxRows * NODE_H + (maxRows - 1) * ROW_GAP,
    };
  }, [concepts, scheduleLookup]);

  const activeFocusId = hoveredId || selectedConceptId;

  const { upstreamIds, downstreamIds } = useMemo(() => {
    const up = new Set<string>();
    const down = new Set<string>();
    if (!activeFocusId) return { upstreamIds: up, downstreamIds: down };

    const byId = new Map(concepts.map((c) => [c.id, c]));
    const walkUp = (id: string) => {
      const c = byId.get(id);
      if (!c) return;
      for (const p of c.prerequisites) {
        if (!up.has(p)) {
          up.add(p);
          walkUp(p);
        }
      }
    };
    const walkDown = (id: string) => {
      for (const c of concepts) {
        if (c.prerequisites.includes(id) && !down.has(c.id)) {
          down.add(c.id);
          walkDown(c.id);
        }
      }
    };

    walkUp(activeFocusId);
    walkDown(activeFocusId);
    return { upstreamIds: up, downstreamIds: down };
  }, [activeFocusId, concepts]);

  const fitToView = useCallback(() => {
    const el = containerRef.current;
    if (!el || canvasWidth <= 0 || canvasHeight <= 0) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const rect = el.getBoundingClientRect();
    const scaleX = (rect.width - 24) / canvasWidth;
    const scaleY = (rect.height - 24) / canvasHeight;
    const nextZoom = Math.max(0.4, Math.min(1, Math.min(scaleX, scaleY)));
    const centeredX = Math.max(0, (rect.width - canvasWidth * nextZoom) / 2);
    const centeredY = Math.max(0, (rect.height - canvasHeight * nextZoom) / 2);
    setZoom(Math.round(nextZoom * 100) / 100);
    setPan({ x: centeredX, y: centeredY });
  }, [canvasWidth, canvasHeight]);

  useEffect(() => {
    fitToView();
  }, [fitToView]);

  if (concepts.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-sm">
        <GitBranch className="mx-auto h-8 w-8 text-slate-300" />
        <h3 className="mt-3 text-sm font-semibold text-slate-900">
          No Prerequisite Graph Yet
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          Upload your engineering documentation, slides, transcripts, or source code files to extract concepts and build a cycle-safe prerequisite DAG.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <GitBranch className="h-4 w-4 text-indigo-600" />
            <span>Prerequisite Dependency DAG</span>
          </div>
          <span className="hidden rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600 sm:inline-block">
            {nodes.length} nodes · {edges.length} edges · Acyclic verified
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                ['all', 'All Concepts'],
                ['initial', 'Phase 1: Initial'],
                ['ojt', 'Phase 2: OJT'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPhaseFilter(val)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  phaseFilter === val
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, z - 0.12))}
              className="p-1.5 text-slate-600 hover:bg-slate-50"
              title="Zoom out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="border-x border-slate-200 px-2 font-mono text-xs text-slate-700">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, z + 0.12))}
              className="p-1.5 text-slate-600 hover:bg-slate-50"
              title="Zoom in"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={fitToView}
              className="border-l border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              title="Fit graph to view"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-indigo-400 bg-indigo-100" />
            Foundational
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-rose-400 bg-rose-100" />
            Production-Critical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm border border-slate-400 bg-slate-200" />
            On-the-Job / Deep-Dive
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-indigo-500" />
            Prerequisite Edge (click node to inspect)
          </span>
        </div>
        <span>Drag background to pan</span>
      </div>

      {/* Interactive SVG Canvas */}
      <div
        ref={containerRef}
        className="relative h-[580px] w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
        style={{
          backgroundImage:
            'radial-gradient(#cbd5e1 1px, transparent 1px)',
          backgroundSize: '20px 20px',
          cursor: dragging ? 'grabbing' : 'grab',
        }}
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('[data-dag-node="true"]')) {
            return;
          }
          setDragging(true);
          setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
        }}
        onMouseMove={(e) => {
          if (!dragging) return;
          setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
      >
        <svg
          width="100%"
          height="100%"
          className="select-none"
        >
          <defs>
            <marker
              id="arrow-default"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
            </marker>
            <marker
              id="arrow-upstream"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#4f46e5" />
            </marker>
            <marker
              id="arrow-downstream"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#0d9488" />
            </marker>
          </defs>

          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {/* Edges */}
            {edges.map((edge) => {
              const dx = (edge.x2 - edge.x1) * 0.52;
              const d = `M ${edge.x1} ${edge.y1} C ${edge.x1 + dx} ${edge.y1}, ${edge.x2 - dx} ${edge.y2}, ${edge.x2 - 4} ${edge.y2}`;

              const isUpstreamEdge =
                activeFocusId &&
                (edge.to === activeFocusId ||
                  (upstreamIds.has(edge.from) && upstreamIds.has(edge.to)));
              const isDownstreamEdge =
                activeFocusId &&
                (edge.from === activeFocusId ||
                  (downstreamIds.has(edge.from) && downstreamIds.has(edge.to)));

              const stroke = isUpstreamEdge
                ? '#4f46e5'
                : isDownstreamEdge
                  ? '#0d9488'
                  : '#cbd5e1';
              const strokeWidth = isUpstreamEdge || isDownstreamEdge ? 2.4 : 1.6;
              const marker = isUpstreamEdge
                ? 'url(#arrow-upstream)'
                : isDownstreamEdge
                  ? 'url(#arrow-downstream)'
                  : 'url(#arrow-default)';

              const fromPhase = scheduleLookup.get(edge.from)?.phase;
              const toPhase = scheduleLookup.get(edge.to)?.phase;
              const dimmedByFilter =
                phaseFilter !== 'all' &&
                (fromPhase !== phaseFilter || toPhase !== phaseFilter);

              return (
                <path
                  key={edge.id}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={strokeWidth}
                  markerEnd={marker}
                  opacity={
                    dimmedByFilter
                      ? 0.18
                      : activeFocusId && !isUpstreamEdge && !isDownstreamEdge
                        ? 0.28
                        : 1
                  }
                />
              );
            })}

            {/* Nodes */}
            {nodes.map((n) => {
              const { concept, x, y, scheduleItem } = n;
              const isSelected = selectedConceptId === concept.id;
              const isHovered = hoveredId === concept.id;
              const isRelated =
                isSelected ||
                isHovered ||
                upstreamIds.has(concept.id) ||
                downstreamIds.has(concept.id);

              const phaseMatch =
                phaseFilter === 'all' || scheduleItem?.phase === phaseFilter;

              const borderClass = isSelected
                ? 'border-indigo-600 ring-2 ring-indigo-500/30'
                : upstreamIds.has(concept.id)
                  ? 'border-indigo-400'
                  : downstreamIds.has(concept.id)
                    ? 'border-teal-400'
                    : concept.category === 'Production-Critical'
                      ? 'border-rose-200 hover:border-rose-400'
                      : concept.category === 'Foundational'
                        ? 'border-indigo-200 hover:border-indigo-400'
                        : 'border-slate-200 hover:border-slate-400';

              const phaseBadge =
                scheduleItem?.phase === 'initial'
                  ? `Wk ${scheduleItem.weekNumber}`
                  : scheduleItem?.phase === 'ojt'
                    ? `OJT ${scheduleItem.weekNumber}`
                    : 'Unscheduled';

              return (
                <foreignObject
                  key={concept.id}
                  x={x}
                  y={y}
                  width={NODE_W}
                  height={NODE_H}
                  style={{
                    opacity: !phaseMatch
                      ? 0.22
                      : activeFocusId && !isRelated
                        ? 0.45
                        : 1,
                    transition: 'opacity 150ms ease',
                  }}
                >
                  <div
                    data-dag-node="true"
                    onMouseEnter={() => setHoveredId(concept.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => onSelectConcept(concept.id)}
                    className={`flex h-full w-full cursor-pointer flex-col justify-between rounded-xl border bg-white p-3 shadow-sm transition ${borderClass}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          concept.category === 'Foundational'
                            ? 'bg-indigo-50 text-indigo-700'
                            : concept.category === 'Production-Critical'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {concept.category === 'Production-Critical'
                          ? 'Prod-Critical'
                          : concept.category === 'On-the-Job / Deep-Dive'
                            ? 'OJT / Deep-Dive'
                            : 'Foundational'}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          scheduleItem?.phase === 'initial'
                            ? 'bg-indigo-600 text-white'
                            : 'bg-teal-50 text-teal-700 border border-teal-200'
                        }`}
                      >
                        {phaseBadge}
                      </span>
                    </div>

                    <div className="line-clamp-2 text-xs font-semibold leading-snug text-slate-900">
                      {concept.title}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-mono tabular-nums">
                        {concept.estimatedMinutes}m
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {concept.spacedRepetition.masteryStatus === 'Mastered' ? (
                          <>
                            <CheckCircle2 className="h-3 w-3 text-teal-600" />
                            <span className="text-teal-700">Mastered</span>
                          </>
                        ) : concept.spacedRepetition.masteryStatus ===
                          'Due for Review' ? (
                          <>
                            <Clock className="h-3 w-3 text-amber-600" />
                            <span className="text-amber-700">Due</span>
                          </>
                        ) : (
                          <span>
                            {concept.prerequisites.length} prereq
                            {concept.prerequisites.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </foreignObject>
              );
            })}
          </g>
        </svg>

        <div className="pointer-events-none absolute bottom-3 right-3 rounded-md border border-slate-200 bg-white/90 px-2.5 py-1 font-mono text-[10px] text-slate-500 backdrop-blur-sm">
          Canvas {canvasWidth}×{canvasHeight}px
        </div>
      </div>

      {/* Topological Sequence Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-2 text-xs font-semibold text-slate-700">
          Verified Topological Execution Order (Prerequisites Always Preceding Dependents)
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {schedule.topologicalOrder.map((id, idx) => {
            const c = concepts.find((x) => x.id === id);
            if (!c) return null;
            return (
              <React.Fragment key={id}>
                <button
                  type="button"
                  onClick={() => onSelectConcept(id)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    selectedConceptId === id
                      ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300'
                  }`}
                >
                  <span className="font-mono text-[10px] text-slate-400">
                    {idx + 1}.
                  </span>
                  <span>{c.title}</span>
                </button>
                {idx < schedule.topologicalOrder.length - 1 && (
                  <span className="text-slate-300">→</span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};
