import {
  Concept,
  ConceptCategory,
  ScheduledConceptItem,
  ScheduleWarning,
  TimeConstraints,
  TrainingSchedule,
  WeekAllocation,
} from '../shared/types.js';

const CATEGORY_RANK: Record<ConceptCategory, number> = {
  Foundational: 0,
  'Production-Critical': 1,
  'On-the-Job / Deep-Dive': 2,
};

export interface CycleBreakResult {
  concepts: Concept[];
  cycleBrokenCount: number;
}

/**
 * Ensures the concept prerequisite graph is a strict DAG by removing back-edges via DFS.
 */
export function breakPrerequisiteCycles(concepts: Concept[]): CycleBreakResult {
  const validIds = new Set(concepts.map((c) => c.id));
  const sanitized = concepts.map((c) => ({
    ...c,
    prerequisites: Array.from(
      new Set(c.prerequisites.filter((p) => validIds.has(p) && p !== c.id)),
    ),
  }));

  // Edges: prereq -> dependent
  const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=visited
  const byId = new Map(sanitized.map((c) => [c.id, c]));
  let cycleBrokenCount = 0;

  // Build adjacency prereq -> dependents
  const dependentsMap = new Map<string, string[]>();
  for (const c of sanitized) {
    dependentsMap.set(c.id, []);
  }
  for (const c of sanitized) {
    for (const p of c.prerequisites) {
      dependentsMap.get(p)?.push(c.id);
    }
  }

  const edgesToRemove = new Set<string>(); // "prereq->dependent"

  function dfs(nodeId: string) {
    state.set(nodeId, 1);
    const deps = dependentsMap.get(nodeId) || [];
    for (const depId of deps) {
      const s = state.get(depId) || 0;
      if (s === 1) {
        // Back-edge detected: nodeId -> depId creates cycle; remove nodeId from depId.prerequisites
        edgesToRemove.add(`${nodeId}->${depId}`);
        cycleBrokenCount += 1;
      } else if (s === 0) {
        dfs(depId);
      }
    }
    state.set(nodeId, 2);
  }

  // Visit Foundational nodes first so back-edges are more likely broken on higher-level nodes
  const ordered = [...sanitized].sort(
    (a, b) => CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category],
  );
  for (const c of ordered) {
    if ((state.get(c.id) || 0) === 0) {
      dfs(c.id);
    }
  }

  if (edgesToRemove.size > 0) {
    for (const c of sanitized) {
      c.prerequisites = c.prerequisites.filter(
        (p) => !edgesToRemove.has(`${p}->${c.id}`),
      );
    }
  }

  // Also ensure no self-loops remain
  for (const c of sanitized) {
    c.prerequisites = c.prerequisites.filter((p) => byId.has(p) && p !== c.id);
  }

  return { concepts: sanitized, cycleBrokenCount };
}

function computeDownstreamWeight(concepts: Concept[]): Map<string, number> {
  const dependents = new Map<string, string[]>();
  for (const c of concepts) dependents.set(c.id, []);
  for (const c of concepts) {
    for (const p of c.prerequisites) {
      dependents.get(p)?.push(c.id);
    }
  }

  const memo = new Map<string, number>();
  function countReachable(id: string, visited: Set<string>): number {
    if (memo.has(id)) return memo.get(id)!;
    let count = 0;
    for (const dep of dependents.get(id) || []) {
      if (!visited.has(dep)) {
        visited.add(dep);
        count += 1 + countReachable(dep, visited);
      }
    }
    memo.set(id, count);
    return count;
  }

  for (const c of concepts) {
    countReachable(c.id, new Set([c.id]));
  }
  return memo;
}

export function computeTopologicalOrder(
  concepts: Concept[],
  pinnedConceptIds: string[] = [],
): string[] {
  const pinnedSet = new Set(pinnedConceptIds);
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const inDegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const c of concepts) {
    inDegree.set(c.id, c.prerequisites.length);
    dependents.set(c.id, []);
  }
  for (const c of concepts) {
    for (const p of c.prerequisites) {
      dependents.get(p)?.push(c.id);
    }
  }

  const downstreamWeight = computeDownstreamWeight(concepts);
  const queue: Concept[] = [];
  for (const c of concepts) {
    if ((inDegree.get(c.id) || 0) === 0) {
      queue.push(c);
    }
  }

  const sortQueue = () => {
    queue.sort((a, b) => {
      const pinDiff = Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id));
      if (pinDiff !== 0) return pinDiff;
      const catDiff = CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category];
      if (catDiff !== 0) return catDiff;
      const weightDiff =
        (downstreamWeight.get(b.id) || 0) - (downstreamWeight.get(a.id) || 0);
      if (weightDiff !== 0) return weightDiff;
      return a.estimatedMinutes - b.estimatedMinutes;
    });
  };

  sortQueue();
  const order: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current.id);
    for (const depId of dependents.get(current.id) || []) {
      const nextDeg = (inDegree.get(depId) || 1) - 1;
      inDegree.set(depId, nextDeg);
      if (nextDeg === 0) {
        const depConcept = byId.get(depId);
        if (depConcept) {
          queue.push(depConcept);
          sortQueue();
        }
      }
    }
  }

  // Defensive append if anything remained
  for (const c of concepts) {
    if (!order.includes(c.id)) {
      order.push(c.id);
    }
  }

  return order;
}

export function buildTrainingSchedule(
  rawConcepts: Concept[],
  constraints: TimeConstraints,
  completedWeekNumbers: number[] = [],
): TrainingSchedule {
  const { concepts, cycleBrokenCount } = breakPrerequisiteCycles(rawConcepts);
  const byId = new Map(concepts.map((c) => [c.id, c]));
  const pinnedSet = new Set(constraints.pinnedConceptIds || []);
  const completedSet = new Set(completedWeekNumbers);

  const topologicalOrder = computeTopologicalOrder(
    concepts,
    constraints.pinnedConceptIds,
  );

  // Critical path minutes via longest path in DAG
  const longestToNode = new Map<string, number>();
  let criticalPathMinutes = 0;
  for (const id of topologicalOrder) {
    const c = byId.get(id)!;
    const maxPrereq = c.prerequisites.reduce(
      (max, p) => Math.max(max, longestToNode.get(p) || 0),
      0,
    );
    const total = maxPrereq + c.estimatedMinutes;
    longestToNode.set(id, total);
    if (total > criticalPathMinutes) criticalPathMinutes = total;
  }

  // Initialize Phase 1 weeks
  const initialWeeksCount = Math.max(1, Math.min(8, Math.round(constraints.initialWeeks)));
  const initialWeeks: WeekAllocation[] = [];
  for (let w = 1; w <= initialWeeksCount; w++) {
    const hours =
      constraints.weekCapacityOverrides[w] !== undefined
        ? Math.max(0, constraints.weekCapacityOverrides[w])
        : Math.max(1, constraints.initialHoursPerWeek);
    const capacityMinutes = Math.round(hours * 60);
    initialWeeks.push({
      phase: 'initial',
      weekNumber: w,
      label: `Week ${w}`,
      capacityMinutes,
      allocatedMinutes: 0,
      utilizationPercent: 0,
      overloaded: false,
      completed: completedSet.has(w),
      items: [],
    });
  }

  const ojtCapacityPerWeek = Math.max(60, Math.round(constraints.ojtHoursPerWeek * 60));
  const ojtWeeks: WeekAllocation[] = [];
  const ensureOjtWeek = (weekNum: number): WeekAllocation => {
    while (ojtWeeks.length < weekNum) {
      const nextNum = ojtWeeks.length + 1;
      ojtWeeks.push({
        phase: 'ojt',
        weekNumber: nextNum,
        label: `OJT Week ${nextNum}`,
        capacityMinutes: ojtCapacityPerWeek,
        allocatedMinutes: 0,
        utilizationPercent: 0,
        overloaded: false,
        completed: false,
        items: [],
      });
    }
    return ojtWeeks[weekNum - 1];
  };

  // Track placement of each concept: phase + weekNumber
  const placement = new Map<
    string,
    { phase: 'initial' | 'ojt'; weekNumber: number }
  >();
  const deferredCriticalTitles: string[] = [];
  const deferredCriticalIds: string[] = [];
  const deferredPrereqIds: string[] = [];

  for (const id of topologicalOrder) {
    const c = byId.get(id)!;
    const isPinned = pinnedSet.has(c.id);

    // Check prerequisites
    let anyPrereqInOjt = false;
    let minInitialWeek = 1;
    let minOjtWeek = 1;

    for (const pId of c.prerequisites) {
      const pPlace = placement.get(pId);
      if (!pPlace) continue;
      if (pPlace.phase === 'ojt') {
        anyPrereqInOjt = true;
        minOjtWeek = Math.max(minOjtWeek, pPlace.weekNumber);
      } else {
        minInitialWeek = Math.max(minInitialWeek, pPlace.weekNumber);
      }
    }

    let placedInInitial = false;
    let deferralReason: ScheduledConceptItem['deferralReason'] = null;

    const eligibleForInitial =
      !anyPrereqInOjt &&
      (c.category !== 'On-the-Job / Deep-Dive' || isPinned);

    if (eligibleForInitial) {
      for (let w = minInitialWeek; w <= initialWeeksCount; w++) {
        const week = initialWeeks[w - 1];
        if (week.allocatedMinutes + c.estimatedMinutes <= week.capacityMinutes) {
          week.allocatedMinutes += c.estimatedMinutes;
          week.items.push({
            conceptId: c.id,
            title: c.title,
            category: c.category,
            estimatedMinutes: c.estimatedMinutes,
            phase: 'initial',
            weekNumber: w,
            deferralReason: null,
            pinned: isPinned,
          });
          placement.set(c.id, { phase: 'initial', weekNumber: w });
          placedInInitial = true;
          break;
        }
      }
      if (!placedInInitial) {
        deferralReason = 'Time Budget Capacity';
      }
    } else if (anyPrereqInOjt) {
      deferralReason = 'Prerequisite Deferred to OJT';
      deferredPrereqIds.push(c.id);
    } else {
      deferralReason = 'OJT Deep-Dive';
    }

    if (!placedInInitial) {
      if (c.category === 'Foundational' || c.category === 'Production-Critical') {
        deferredCriticalTitles.push(c.title);
        deferredCriticalIds.push(c.id);
      }

      // Place in Phase 2 OJT week >= minOjtWeek
      let w = minOjtWeek;
      while (true) {
        const week = ensureOjtWeek(w);
        if (
          week.allocatedMinutes + c.estimatedMinutes <= week.capacityMinutes ||
          week.items.length === 0
        ) {
          week.allocatedMinutes += c.estimatedMinutes;
          week.items.push({
            conceptId: c.id,
            title: c.title,
            category: c.category,
            estimatedMinutes: c.estimatedMinutes,
            phase: 'ojt',
            weekNumber: w,
            deferralReason,
            pinned: isPinned,
          });
          placement.set(c.id, { phase: 'ojt', weekNumber: w });
          break;
        }
        w += 1;
      }
    }
  }

  // Finalize utilization metrics
  for (const w of initialWeeks) {
    w.utilizationPercent =
      w.capacityMinutes > 0
        ? Math.round((w.allocatedMinutes / w.capacityMinutes) * 100)
        : w.allocatedMinutes > 0
          ? 100
          : 0;
    w.overloaded = w.allocatedMinutes > w.capacityMinutes;
  }
  for (const w of ojtWeeks) {
    w.utilizationPercent =
      w.capacityMinutes > 0
        ? Math.round((w.allocatedMinutes / w.capacityMinutes) * 100)
        : 100;
    w.overloaded = w.allocatedMinutes > w.capacityMinutes;
  }

  const initialCapacityMinutes = initialWeeks.reduce(
    (sum, w) => sum + w.capacityMinutes,
    0,
  );
  const initialAllocatedMinutes = initialWeeks.reduce(
    (sum, w) => sum + w.allocatedMinutes,
    0,
  );
  const ojtAllocatedMinutes = ojtWeeks.reduce(
    (sum, w) => sum + w.allocatedMinutes,
    0,
  );

  const criticalConcepts = concepts.filter(
    (c) =>
      c.category === 'Foundational' || c.category === 'Production-Critical',
  );
  const criticalCoveredInInitial = criticalConcepts.filter(
    (c) => placement.get(c.id)?.phase === 'initial',
  ).length;

  const readinessScore =
    concepts.length === 0
      ? 0
      : criticalConcepts.length === 0
        ? 100
        : Math.round((criticalCoveredInInitial / criticalConcepts.length) * 100);

  const warnings: ScheduleWarning[] = [];

  if (cycleBrokenCount > 0) {
    warnings.push({
      id: 'cycle-broken',
      severity: 'info',
      title: 'Circular Dependencies Auto-Resolved',
      message: `Detected and removed ${cycleBrokenCount} cyclic prerequisite edge(s) to guarantee a valid topological DAG.`,
    });
  }

  if (criticalPathMinutes > initialCapacityMinutes) {
    warnings.push({
      id: 'critical-path-exceeded',
      severity: 'critical',
      title: 'Critical Prerequisite Path Exceeds Initial Window',
      message: `Longest prerequisite chain requires ${(criticalPathMinutes / 60).toFixed(1)}h, exceeding your ${(initialCapacityMinutes / 60).toFixed(1)}h Phase 1 budget.`,
    });
  }

  if (deferredCriticalTitles.length > 0) {
    warnings.push({
      id: 'critical-deferred',
      severity: 'warning',
      title: `${deferredCriticalTitles.length} Core Concept${deferredCriticalTitles.length > 1 ? 's' : ''} Deferred to Phase 2 OJT`,
      message: `Due to current time constraints, ${deferredCriticalTitles.slice(0, 3).join(', ')}${deferredCriticalTitles.length > 3 ? ` +${deferredCriticalTitles.length - 3} more` : ''} moved to On-the-Job learning.`,
      affectedConceptIds: deferredCriticalIds,
    });
  }

  const maxWeekCap = Math.max(...initialWeeks.map((w) => w.capacityMinutes), 0);
  const oversizedConcepts = concepts.filter(
    (c) =>
      c.category !== 'On-the-Job / Deep-Dive' && c.estimatedMinutes > maxWeekCap,
  );
  if (oversizedConcepts.length > 0) {
    warnings.push({
      id: 'single-week-cap',
      severity: 'warning',
      title: 'Concept Duration Exceeds Single-Week Budget',
      message: `${oversizedConcepts.map((c) => c.title).join(', ')} exceed(s) max single-week capacity (${(maxWeekCap / 60).toFixed(1)}h) and was placed in OJT.`,
      affectedConceptIds: oversizedConcepts.map((c) => c.id),
    });
  }

  if (ojtWeeks.some((w) => w.overloaded)) {
    warnings.push({
      id: 'ojt-overload',
      severity: 'info',
      title: 'OJT Week Exceeds Weekly Cap',
      message: `At least one OJT concept exceeds ${constraints.ojtHoursPerWeek}h/week; consider increasing OJT weekly hours for smoother pacing.`,
    });
  }

  return {
    initialWeeks,
    ojtWeeks,
    topologicalOrder,
    criticalPathMinutes,
    initialCapacityMinutes,
    initialAllocatedMinutes,
    ojtAllocatedMinutes,
    readinessScore,
    deferredCriticalCount: deferredCriticalTitles.length,
    warnings,
  };
}
