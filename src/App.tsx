import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuthUser,
  ReviewRating,
  TimeConstraints,
  WorkspaceState,
} from '@shared/types';
import {
  BrainCircuit,
  CalendarDays,
  CheckCircle2,
  Download,
  FastForward,
  GitFork,
  Home,
  LayoutDashboard,
  Loader2,
  MessageSquareText,
  RotateCcw,
  Upload,
  User,
  X,
  Zap,
} from 'lucide-react';
import { api, HealthStatus } from './api';
import { AssessmentsTab } from './components/AssessmentsTab';
import { AuthModal } from './components/AuthModal';
import { ConceptInspectorDrawer } from './components/ConceptInspectorDrawer';
import { DagGraphTab } from './components/DagGraphTab';
import { ExportModal } from './components/ExportModal';
import { LandingPage } from './components/LandingPage';
import { OverviewTab } from './components/OverviewTab';
import { ProviderModeBadge, ResourceQaTab } from './components/ResourceQaTab';
import { ScheduleTab } from './components/ScheduleTab';
import { TimeBudgetPanel } from './components/TimeBudgetPanel';
import { UploadPanel } from './components/UploadPanel';

type ActiveTab = 'overview' | 'dag' | 'schedule' | 'assessments' | 'qa';

interface ToastMessage {
  id: number;
  title: string;
  detail?: string;
}

export function App() {
  const [hasLaunched, setHasLaunched] = useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(
    null,
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [assessmentSubTab, setAssessmentSubTab] = useState<'exercise' | 'quiz'>(
    'exercise',
  );
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [isUpdatingConstraints, setIsUpdatingConstraints] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const debounceRef = useRef<number | null>(null);
  const pendingPatchRef = useRef<Partial<TimeConstraints>>({});
  const latestConstraintsRef = useRef<TimeConstraints | null>(null);
  const constraintSeqRef = useRef(0);

  const pushToast = useCallback((title: string, detail?: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, title, detail }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  useEffect(() => {
    latestConstraintsRef.current = workspace?.constraints || null;
  }, [workspace?.constraints]);

  useEffect(() => {
    Promise.all([
      api.getWorkspace(),
      api.getHealth().catch(() => null),
      api.getAuthMe().catch(() => null),
    ])
      .then(([ws, healthRes, authRes]) => {
        setWorkspace(ws);
        latestConstraintsRef.current = ws.constraints;
        if (healthRes) setHealth(healthRes);
        if (authRes) setAuthUser(authRes.user);
        if (ws.concepts.length > 0) {
          setSelectedConceptId(ws.concepts[0].id);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to initialize');
      })
      .finally(() => setLoading(false));
  }, []);

  const handleUpdateConstraints = useCallback(
    (patch: Partial<TimeConstraints>) => {
      // Accumulate patches across debounce ticks so rapid updates never drop earlier sliders/toggles
      const nextPending: Partial<TimeConstraints> = {
        ...pendingPatchRef.current,
        ...patch,
      };
      if (
        patch.weekCapacityOverrides !== undefined ||
        pendingPatchRef.current.weekCapacityOverrides !== undefined
      ) {
        nextPending.weekCapacityOverrides =
          patch.weekCapacityOverrides !== undefined
            ? patch.weekCapacityOverrides
            : pendingPatchRef.current.weekCapacityOverrides;
      }
      pendingPatchRef.current = nextPending;

      setWorkspace((prev) => {
        if (!prev) return prev;
        const mergedConstraints = {
          ...prev.constraints,
          ...nextPending,
        };
        latestConstraintsRef.current = mergedConstraints;
        return { ...prev, constraints: mergedConstraints };
      });

      if (debounceRef.current) {
        window.clearTimeout(debounceRef.current);
      }

      const seq = ++constraintSeqRef.current;
      setIsUpdatingConstraints(true);

      debounceRef.current = window.setTimeout(async () => {
        const patchToSend = pendingPatchRef.current;
        pendingPatchRef.current = {};
        try {
          const updated = await api.updateConstraints(patchToSend);
          if (seq !== constraintSeqRef.current) return;
          latestConstraintsRef.current = updated.constraints;
          setWorkspace(updated);
          pushToast(
            'Schedule re-planned',
            `Phase 1 Readiness: ${updated.schedule.readinessScore}% · ${updated.schedule.deferredCriticalCount} core deferred`,
          );
        } catch (err) {
          if (seq !== constraintSeqRef.current) return;
          pushToast(
            'Re-plan error',
            err instanceof Error ? err.message : 'Update failed',
          );
        } finally {
          if (seq === constraintSeqRef.current) {
            setIsUpdatingConstraints(false);
          }
        }
      }, 120);
    },
    [pushToast],
  );

  const handleIngestFiles = async (files: File[], datasetName?: string) => {
    const ws = await api.ingestFiles(files, datasetName);
    setWorkspace(ws);
    setSelectedConceptId(ws.concepts[0]?.id || null);
    setDrawerOpen(false);
    pushToast(
      'Archive ingested & structured',
      `${ws.ingestionStats.rawFilesIngested} files → ${ws.ingestionStats.uniqueConceptsExtracted} concepts (${ws.ingestionStats.deduplicationPercent}% merged)`,
    );
  };

  const handleTimeCrunch = async () => {
    const activeConstraints = latestConstraintsRef.current || workspace?.constraints;
    if (!activeConstraints) return;
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingPatchRef.current = {};
    const seq = ++constraintSeqRef.current;

    const isAlreadyCrunched =
      activeConstraints.initialWeeks <= 2 &&
      activeConstraints.initialHoursPerWeek <= 7;

    const patch: Partial<TimeConstraints> = isAlreadyCrunched
      ? {
          initialWeeks: 3,
          initialHoursPerWeek: 12,
          ojtHoursPerWeek: 3,
          weekCapacityOverrides: {},
        }
      : {
          initialWeeks: 2,
          initialHoursPerWeek: 7,
          ojtHoursPerWeek: 3,
          weekCapacityOverrides: {},
        };

    setIsUpdatingConstraints(true);
    try {
      const updated = await api.updateConstraints(patch);
      if (seq !== constraintSeqRef.current) return;
      latestConstraintsRef.current = updated.constraints;
      setWorkspace(updated);
      pushToast(
        isAlreadyCrunched
          ? 'Restored standard 3w × 12h/wk budget'
          : 'Time Crunch Simulated (2w × 7h/wk)',
        `${updated.schedule.deferredCriticalCount} core concept(s) dynamically shifted to Phase 2 OJT`,
      );
    } finally {
      if (seq === constraintSeqRef.current) {
        setIsUpdatingConstraints(false);
      }
    }
  };

  const handleSimulateAdvance = async (
    days: number,
    completeNextWeek = false,
  ) => {
    setIsSimulating(true);
    try {
      const ws = await api.simulateAdvance({ days, completeNextWeek });
      setWorkspace(ws);
      const dueCount = ws.concepts.filter(
        (c) => c.spacedRepetition.masteryStatus === 'Due for Review',
      ).length;
      pushToast(
        completeNextWeek
          ? `Week completed · Clock +${days}d (${ws.currentDate})`
          : `Clock advanced +${days} days (${ws.currentDate})`,
        `${dueCount} concept(s) currently due for SM-2 review`,
      );
    } finally {
      setIsSimulating(false);
    }
  };

  const handleReset = async () => {
    setIsSimulating(true);
    try {
      const ws = await api.resetWorkspace();
      setWorkspace(ws);
      setSelectedConceptId(ws.concepts[0]?.id || null);
      setDrawerOpen(false);
      pushToast('Workspace reset to default state');
    } finally {
      setIsSimulating(false);
    }
  };

  const handleTogglePin = useCallback(
    (conceptId: string) => {
      const activeConstraints =
        latestConstraintsRef.current || workspace?.constraints;
      if (!activeConstraints) return;
      const existing = new Set(activeConstraints.pinnedConceptIds);
      const willPin = !existing.has(conceptId);
      if (willPin) {
        existing.add(conceptId);
      } else {
        existing.delete(conceptId);
      }
      handleUpdateConstraints({
        pinnedConceptIds: Array.from(existing),
      });
      pushToast(
        willPin
          ? 'Pinned to Phase 1 priority'
          : 'Unpinned from Phase 1 priority',
      );
    },
    [workspace?.constraints, handleUpdateConstraints, pushToast],
  );

  const handleAdjustWeekCapacity = useCallback(
    (weekNumber: number, nextHours: number) => {
      const activeConstraints =
        latestConstraintsRef.current || workspace?.constraints;
      if (!activeConstraints) return;
      const clamped = Math.max(0, Math.min(40, nextHours));
      handleUpdateConstraints({
        weekCapacityOverrides: {
          ...activeConstraints.weekCapacityOverrides,
          [weekNumber]: clamped,
        },
      });
    },
    [workspace?.constraints, handleUpdateConstraints],
  );

  const handleSignIn = async (email: string, password: string) => {
    const res = await api.signIn(email, password);
    setAuthUser(res.user);
    const ws = await api.getWorkspace();
    latestConstraintsRef.current = ws.constraints;
    setWorkspace(ws);
    pushToast(`Signed in as ${res.user.name}`, 'Personal workspace loaded');
  };

  const handleSignUp = async (
    email: string,
    password: string,
    name?: string,
  ) => {
    const res = await api.signUp(email, password, name);
    setAuthUser(res.user);
    const ws = await api.getWorkspace();
    latestConstraintsRef.current = ws.constraints;
    setWorkspace(ws);
    pushToast(`Account created for ${res.user.name}`, 'Personal workspace ready');
  };

  const handleSignOut = async () => {
    await api.signOut();
    setAuthUser(null);
    const ws = await api.getWorkspace();
    latestConstraintsRef.current = ws.constraints;
    setWorkspace(ws);
    pushToast('Switched to Guest Demo Mode');
  };

  const handleSelectConcept = (conceptId: string) => {
    setSelectedConceptId(conceptId);
    setDrawerOpen(true);
  };

  const handleOpenAssessment = (
    conceptId: string,
    mode: 'exercise' | 'quiz',
  ) => {
    setSelectedConceptId(conceptId);
    setAssessmentSubTab(mode);
    setDrawerOpen(false);
    setActiveTab('assessments');
  };

  const handleUpdateExercise = async (
    conceptId: string,
    completed: boolean,
    notes: string,
  ) => {
    const ws = await api.updateExercise(conceptId, completed, notes);
    setWorkspace(ws);
    pushToast(
      completed ? 'Hands-on lab marked complete' : 'Lab notes saved',
    );
  };

  const handleSubmitQuiz = async (conceptId: string, answers: number[]) => {
    const res = await api.submitQuiz(conceptId, answers);
    setWorkspace(res.workspace);
    pushToast(
      `Quiz graded: ${res.quizResult.scorePercent}%`,
      `SM-2 interval updated (${res.quizResult.ratingApplied})`,
    );
    return res.quizResult;
  };

  const handleLogReview = async (conceptId: string, rating: ReviewRating) => {
    const ws = await api.logReview(conceptId, rating);
    setWorkspace(ws);
    const updated = ws.concepts.find((c) => c.id === conceptId);
    pushToast(
      `SM-2 review logged (${rating})`,
      updated
        ? `Next review: ${updated.spacedRepetition.nextReviewDate} (${updated.spacedRepetition.intervalDays}d)`
        : undefined,
    );
  };

  const dueCount = useMemo(
    () =>
      workspace?.concepts.filter(
        (c) => c.spacedRepetition.masteryStatus === 'Due for Review',
      ).length || 0,
    [workspace],
  );

  const inspectedConcept = useMemo(
    () =>
      drawerOpen && workspace
        ? workspace.concepts.find((c) => c.id === selectedConceptId) || null
        : null,
    [drawerOpen, workspace, selectedConceptId],
  );

  const handleLaunchFromLanding = useCallback(() => {
    setHasLaunched(true);
  }, []);

  if (!hasLaunched) {
    return <LandingPage onLaunch={handleLaunchFromLanding} />;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 text-slate-700">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="text-sm font-medium">
          Initializing AdaptPath AI workspace...
        </p>
      </div>
    );
  }

  if (error || !workspace) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center">
        <p className="text-sm font-semibold text-rose-700">
          {error || 'Workspace unavailable'}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  const isCrunched =
    workspace.constraints.initialWeeks <= 2 &&
    workspace.constraints.initialHoursPerWeek <= 7;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Brand (click to return to Landing Page) */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setHasLaunched(false)}
              title="Back to Landing Page"
              className="group flex items-center gap-3 text-left focus:outline-none"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm transition group-hover:bg-indigo-700">
                <BrainCircuit className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold tracking-tight text-slate-900 group-hover:text-indigo-700">
                    AdaptPath AI
                  </h1>
                  <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                    UNISYS PS 08 · CODE RED &apos;26
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Adaptive Engineering Curriculum & Spaced-Repetition Planner
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => setHasLaunched(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              title="Return to Landing Overview"
            >
              <Home className="h-3 w-3" />
              <span className="hidden sm:inline">Home</span>
            </button>
          </div>

          {/* Upload & Workspace Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Files
            </button>

            <div className="hidden h-5 w-px bg-slate-200 md:block" />

            <button
              type="button"
              onClick={handleTimeCrunch}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                isCrunched
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300 hover:bg-amber-50/50'
              }`}
              title="Toggle tight 2w × 7h/wk onboarding budget to observe dynamic OJT deferral"
            >
              <Zap className="h-3.5 w-3.5 text-amber-600" />
              {isCrunched ? 'Restore Normal Budget' : 'Simulate Time Crunch'}
            </button>

            <button
              type="button"
              disabled={isSimulating}
              onClick={() => handleSimulateAdvance(7, false)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              title="Advance simulated date by +7 days to surface SM-2 reviews"
            >
              <FastForward className="h-3.5 w-3.5 text-indigo-600" />
              +7 Days
            </button>

            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-slate-500" />
              Export
            </button>

            <button
              type="button"
              disabled={isSimulating}
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              title="Reset Workspace"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                authUser
                  ? 'border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
              title="Optional Sign In / Save Personal Plan"
            >
              <User className="h-3.5 w-3.5" />
              <span>{authUser ? authUser.name : 'Guest Mode'}</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="border-t border-slate-100 bg-slate-50/70">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between px-4 sm:px-6">
            <nav className="-mb-px flex gap-1 overflow-x-auto">
              {(
                [
                  {
                    id: 'overview',
                    label: 'Overview & Ingestion',
                    icon: LayoutDashboard,
                  },
                  {
                    id: 'dag',
                    label: 'Prerequisite Graph (DAG)',
                    icon: GitFork,
                  },
                  {
                    id: 'schedule',
                    label: 'Learning Schedule (Initial vs. OJT)',
                    icon: CalendarDays,
                  },
                  {
                    id: 'assessments',
                    label: 'Assessments & Spaced Repetition',
                    icon: CheckCircle2,
                    badge: dueCount > 0 ? dueCount : undefined,
                  },
                  {
                    id: 'qa',
                    label: 'Resource Q&A',
                    icon: MessageSquareText,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition ${
                      active
                        ? 'border-indigo-600 text-indigo-700'
                        : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                    {'badge' in tab && tab.badge !== undefined && (
                      <span className="rounded-full bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800">
                        {tab.badge} due
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="hidden items-center gap-2.5 font-mono text-[11px] text-slate-500 lg:flex">
              <ProviderModeBadge
                mode={
                  health?.preferredMode ||
                  workspace.ingestionStats.llmProvider ||
                  'deterministic'
                }
              />
              <span>
                Clock:{' '}
                <strong className="text-slate-800">
                  {workspace.currentDate}
                </strong>
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* Persistent Dynamic Time-Constraint Engine */}
      <TimeBudgetPanel
        constraints={workspace.constraints}
        schedule={workspace.schedule}
        isUpdating={isUpdatingConstraints}
        onUpdate={handleUpdateConstraints}
      />

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {activeTab === 'overview' && (
          <OverviewTab
            workspace={workspace}
            onIngestFiles={handleIngestFiles}
            onSelectConcept={handleSelectConcept}
          />
        )}
        {activeTab === 'dag' && (
          <DagGraphTab
            concepts={workspace.concepts}
            schedule={workspace.schedule}
            selectedConceptId={selectedConceptId}
            onSelectConcept={handleSelectConcept}
          />
        )}
        {activeTab === 'schedule' && (
          <ScheduleTab
            concepts={workspace.concepts}
            schedule={workspace.schedule}
            constraints={workspace.constraints}
            onSelectConcept={handleSelectConcept}
            onTogglePin={handleTogglePin}
            onAdjustWeekCapacity={handleAdjustWeekCapacity}
            onSimulateNextWeek={() => handleSimulateAdvance(7, true)}
            isSimulating={isSimulating}
          />
        )}
        {activeTab === 'assessments' && (
          <AssessmentsTab
            workspace={workspace}
            selectedConceptId={selectedConceptId}
            initialSubTab={assessmentSubTab}
            onSelectConcept={(id) => setSelectedConceptId(id)}
            onUpdateExercise={handleUpdateExercise}
            onSubmitQuiz={handleSubmitQuiz}
            onLogReview={handleLogReview}
            onSimulateDays={(d) => handleSimulateAdvance(d, false)}
          />
        )}
        {activeTab === 'qa' && (
          <ResourceQaTab
            workspace={workspace}
            health={health}
            onAskQuestion={(q) => api.askResourceQa(q)}
          />
        )}
      </main>

      {/* Concept Inspector Drawer */}
      <ConceptInspectorDrawer
        concept={inspectedConcept}
        allConcepts={workspace.concepts}
        schedule={workspace.schedule}
        isPinned={
          inspectedConcept
            ? workspace.constraints.pinnedConceptIds.includes(
                inspectedConcept.id,
              )
            : false
        }
        onClose={() => setDrawerOpen(false)}
        onSelectConcept={(id) => setSelectedConceptId(id)}
        onTogglePin={handleTogglePin}
        onOpenAssessment={handleOpenAssessment}
        onLogReview={handleLogReview}
      />

      {/* Upload Modal */}
      {uploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Upload Raw Training Archive
                </h3>
                <p className="text-xs text-slate-500">
                  Parse, deduplicate, build DAG, and generate an adaptive schedule from your own files
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <UploadPanel
              onIngest={handleIngestFiles}
              onClose={() => setUploadModalOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Export Modal */}
      <ExportModal
        isOpen={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
      />

      {/* Optional Auth Modal */}
      <AuthModal
        isOpen={authModalOpen}
        user={authUser}
        supabaseConfigured={Boolean(health?.supabaseConfigured)}
        onClose={() => setAuthModalOpen(false)}
        onSignIn={handleSignIn}
        onSignUp={handleSignUp}
        onSignOut={handleSignOut}
      />

      {/* Live Toast Feedback */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-white shadow-lg"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
            <div>
              <div className="text-xs font-semibold">{t.title}</div>
              {t.detail && (
                <div className="text-[11px] text-slate-300">{t.detail}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
