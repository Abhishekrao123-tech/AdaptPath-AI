import React, { useEffect, useMemo, useState } from 'react';
import { computeNextSm2Intervals } from '@shared/sm2';
import { Concept, ReviewRating, WorkspaceState } from '@shared/types';
import {
  BookCheck,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  FastForward,
  HelpCircle,
  Search,
  Sparkles,
} from 'lucide-react';
import { CategoryBadge, MasteryBadge } from './BadgeHelpers';

interface AssessmentsTabProps {
  workspace: WorkspaceState;
  selectedConceptId: string | null;
  initialSubTab?: 'exercise' | 'quiz';
  onSelectConcept: (id: string) => void;
  onUpdateExercise: (
    conceptId: string,
    completed: boolean,
    notes: string,
  ) => Promise<void>;
  onSubmitQuiz: (
    conceptId: string,
    answers: number[],
  ) => Promise<{
    scorePercent: number;
    correct: number;
    total: number;
    ratingApplied: ReviewRating;
    results: Array<{
      questionId: string;
      selectedIndex: number;
      correctIndex: number;
      isCorrect: boolean;
      explanation: string;
    }>;
  }>;
  onLogReview: (conceptId: string, rating: ReviewRating) => Promise<void>;
  onSimulateDays: (days: number) => Promise<void>;
}

export const AssessmentsTab: React.FC<AssessmentsTabProps> = ({
  workspace,
  selectedConceptId,
  initialSubTab = 'exercise',
  onSelectConcept,
  onUpdateExercise,
  onSubmitQuiz,
  onLogReview,
  onSimulateDays,
}) => {
  const { concepts, currentDate } = workspace;

  const activeConcept = useMemo(() => {
    return (
      concepts.find((c) => c.id === selectedConceptId) || concepts[0] || null
    );
  }, [concepts, selectedConceptId]);

  const [subTab, setSubTab] = useState<'exercise' | 'quiz'>(initialSubTab);
  const [filter, setFilter] = useState<'all' | 'due' | 'mastered'>('all');
  const [search, setSearch] = useState('');

  // Exercise local state
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const [notes, setNotes] = useState('');
  const [showSolution, setShowSolution] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [savingExercise, setSavingExercise] = useState(false);

  // Quiz local state
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [quizFeedback, setQuizFeedback] = useState<{
    scorePercent: number;
    correct: number;
    total: number;
    ratingApplied: ReviewRating;
    results: Array<{
      questionId: string;
      selectedIndex: number;
      correctIndex: number;
      isCorrect: boolean;
      explanation: string;
    }>;
  } | null>(null);
  const [submittingQuiz, setSubmittingQuiz] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (!activeConcept) return;
    setNotes(activeConcept.spacedRepetition.exerciseNotes || '');
    setCheckedSteps({});
    setShowSolution(false);
    setAnswers({});
    setQuizFeedback(null);
  }, [activeConcept?.id]);

  const dueConcepts = useMemo(
    () =>
      concepts.filter(
        (c) => c.spacedRepetition.masteryStatus === 'Due for Review',
      ),
    [concepts],
  );
  const masteredCount = useMemo(
    () =>
      concepts.filter((c) => c.spacedRepetition.masteryStatus === 'Mastered')
        .length,
    [concepts],
  );
  const exercisesDoneCount = useMemo(
    () => concepts.filter((c) => c.spacedRepetition.exerciseCompleted).length,
    [concepts],
  );

  const filteredConcepts = useMemo(() => {
    return concepts.filter((c) => {
      if (
        filter === 'due' &&
        c.spacedRepetition.masteryStatus !== 'Due for Review'
      ) {
        return false;
      }
      if (
        filter === 'mastered' &&
        c.spacedRepetition.masteryStatus !== 'Mastered'
      ) {
        return false;
      }
      if (
        search.trim() &&
        !c.title.toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [concepts, filter, search]);

  const handleCopyCode = async (code: string) => {
    await navigator.clipboard.writeText(code).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1500);
  };

  const handleSaveExercise = async (completed: boolean) => {
    if (!activeConcept) return;
    setSavingExercise(true);
    try {
      await onUpdateExercise(activeConcept.id, completed, notes);
    } finally {
      setSavingExercise(false);
    }
  };

  const handleQuizSubmit = async () => {
    if (!activeConcept) return;
    setSubmittingQuiz(true);
    try {
      const answerArray = activeConcept.quizQuestions.map((_, idx) =>
        answers[idx] !== undefined ? answers[idx] : -1,
      );
      const res = await onSubmitQuiz(activeConcept.id, answerArray);
      setQuizFeedback(res);
    } finally {
      setSubmittingQuiz(false);
    }
  };

  const renderRatingButtons = (concept: Concept) => {
    const intervals = computeNextSm2Intervals(concept.spacedRepetition);
    const buttons: Array<{
      rating: ReviewRating;
      label: string;
      hint: string;
      style: string;
    }> = [
      {
        rating: 'again',
        label: 'Again',
        hint: `${intervals.again}d`,
        style: 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
      },
      {
        rating: 'hard',
        label: 'Hard',
        hint: `${intervals.hard}d`,
        style: 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100',
      },
      {
        rating: 'good',
        label: 'Good',
        hint: `${intervals.good}d`,
        style: 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100',
      },
      {
        rating: 'easy',
        label: 'Easy',
        hint: `${intervals.easy}d`,
        style: 'border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100',
      },
    ];

    return (
      <div className="flex flex-wrap gap-1.5">
        {buttons.map((b) => (
          <button
            key={b.rating}
            type="button"
            onClick={() => onLogReview(concept.id, b.rating)}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition ${b.style}`}
          >
            <span>{b.label}</span>
            <span className="font-mono text-[10px] opacity-75">+{b.hint}</span>
          </button>
        ))}
      </div>
    );
  };

  if (concepts.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-sm">
        <BookCheck className="mx-auto h-8 w-8 text-slate-300" />
        <h3 className="mt-3 text-sm font-semibold text-slate-900">
          No Exercises or Quizzes Generated Yet
        </h3>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          Upload your raw training materials first. AdaptPath AI will generate hands-on labs, concept quizzes, and SM-2 spaced repetition schedules directly from your files.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Telemetry & Simulation Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <div className="text-[11px] font-medium text-slate-500">
              Simulated Date
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-sm font-semibold text-slate-900">
              <Calendar className="h-3.5 w-3.5 text-indigo-600" />
              {currentDate}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500">
              Due for Review
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-amber-700 tabular-nums">
              {dueConcepts.length} concept{dueConcepts.length === 1 ? '' : 's'}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500">
              Mastered
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-teal-700 tabular-nums">
              {masteredCount} / {concepts.length}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-500">
              Labs Completed
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold text-indigo-700 tabular-nums">
              {exercisesDoneCount} / {concepts.length}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">
            Time Travel (SM-2 Demo):
          </span>
          {[1, 3, 7].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => onSimulateDays(d)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
            >
              <FastForward className="h-3 w-3" />+{d}d
            </button>
          ))}
        </div>
      </div>

      {/* Due Review Queue */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-amber-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Spaced Repetition Review Queue (SM-2)
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Rate recall to dynamically schedule next review interval
          </span>
        </div>

        {dueConcepts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
            Zero concepts due on <strong>{currentDate}</strong>. Take a quiz below to enter concepts into the SM-2 loop, or click <strong>+3d / +7d</strong> above to simulate upcoming reviews!
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {dueConcepts.map((c) => (
              <div
                key={c.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <CategoryBadge category={c.category} compact />
                      <span className="font-mono text-[11px] text-slate-500">
                        EF {c.spacedRepetition.easeFactor.toFixed(2)} · Reps{' '}
                        {c.spacedRepetition.repetitions}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectConcept(c.id)}
                      className="mt-1.5 text-left text-sm font-semibold text-slate-900 hover:text-indigo-700"
                    >
                      {c.title}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConcept(c.id);
                      setSubTab('quiz');
                    }}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Quiz
                  </button>
                </div>
                {renderRatingButtons(c)}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Split Assessment Runner */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Concept Selector */}
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm lg:col-span-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter concepts..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
            {(
              [
                ['all', `All (${concepts.length})`],
                ['due', `Due (${dueConcepts.length})`],
                ['mastered', `Mastered (${masteredCount})`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`flex-1 rounded-md py-1 font-medium transition ${
                  filter === k
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="max-h-[540px] space-y-1.5 overflow-y-auto pr-1">
            {filteredConcepts.map((c) => {
              const selected = activeConcept?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectConcept(c.id)}
                  className={`w-full rounded-lg border p-2.5 text-left transition ${
                    selected
                      ? 'border-indigo-500 bg-indigo-50/70'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="line-clamp-1 text-xs font-semibold text-slate-900">
                      {c.title}
                    </span>
                    {c.spacedRepetition.exerciseCompleted && (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between">
                    <MasteryBadge status={c.spacedRepetition.masteryStatus} />
                    <span className="font-mono text-[10px] text-slate-400">
                      Next: {c.spacedRepetition.nextReviewDate}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Runner Detail */}
        {activeConcept && (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-8">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CategoryBadge category={activeConcept.category} />
                  <MasteryBadge
                    status={activeConcept.spacedRepetition.masteryStatus}
                  />
                </div>
                <h3 className="mt-2 text-lg font-semibold text-slate-900">
                  {activeConcept.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {activeConcept.summary}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-right font-mono text-[11px]">
                <div className="text-slate-500">SM-2 Telemetry</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  EF {activeConcept.spacedRepetition.easeFactor.toFixed(2)} ·
                  Interval {activeConcept.spacedRepetition.intervalDays}d
                </div>
                <div className="text-[10px] text-slate-500">
                  Next: {activeConcept.spacedRepetition.nextReviewDate}
                </div>
              </div>
            </div>

            {/* Sub-tab Switcher */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSubTab('exercise')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                    subTab === 'exercise'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  Hands-On Exercise
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('quiz')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                    subTab === 'quiz'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Concept Quiz ({activeConcept.quizQuestions.length})
                </button>
              </div>

              {activeConcept.spacedRepetition.lastQuizScore !== null && (
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-700">
                  Last Quiz: {activeConcept.spacedRepetition.lastQuizScore}%
                </span>
              )}
            </div>

            {subTab === 'exercise' ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-3.5">
                  <div className="text-xs font-semibold text-indigo-900">
                    {activeConcept.handsOnExercise.title}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">
                    {activeConcept.handsOnExercise.prompt}
                  </p>
                </div>

                {/* Starter Code Block */}
                <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-900">
                  <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-3 py-1.5 text-[11px] text-slate-400">
                    <span className="font-mono uppercase">
                      {activeConcept.handsOnExercise.language}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyCode(
                          activeConcept.handsOnExercise.starterCode,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-slate-300 hover:bg-slate-800"
                    >
                      {copiedCode ? (
                        <>
                          <Check className="h-3 w-3 text-teal-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="max-h-60 overflow-auto p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                    <code>{activeConcept.handsOnExercise.starterCode}</code>
                  </pre>
                </div>

                {/* Verification Checklist */}
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-xs font-semibold text-slate-800">
                    Verification Checklist
                  </div>
                  {activeConcept.handsOnExercise.checklist.map((step, i) => (
                    <label
                      key={i}
                      className="flex cursor-pointer items-start gap-2 text-xs text-slate-700"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(checkedSteps[i])}
                        onChange={(e) =>
                          setCheckedSteps((prev) => ({
                            ...prev,
                            [i]: e.target.checked,
                          }))
                        }
                        className="mt-0.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{step}</span>
                    </label>
                  ))}
                  <div className="pt-1 text-[11px] text-slate-500">
                    <strong>Expected Outcome:</strong>{' '}
                    {activeConcept.handsOnExercise.expectedOutcome}
                  </div>
                </div>

                {/* Reference Solution Collapsible */}
                <div className="rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setShowSolution((v) => !v)}
                    className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                      Inspect Reference Solution & Guardrails
                    </span>
                    {showSolution ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                  {showSolution && (
                    <div className="border-t border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
                      {activeConcept.handsOnExercise.referenceSolution}
                    </div>
                  )}
                </div>

                {/* Engineer Notes & Complete CTA */}
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Implementation Notes (persisted)
                  </label>
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Record edge cases, commands run, or architecture questions..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">
                        Quick Recall Log:
                      </span>
                      {renderRatingButtons(activeConcept)}
                    </div>
                    <button
                      type="button"
                      disabled={savingExercise}
                      onClick={() =>
                        handleSaveExercise(
                          !activeConcept.spacedRepetition.exerciseCompleted,
                        )
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold shadow-sm transition ${
                        activeConcept.spacedRepetition.exerciseCompleted
                          ? 'border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                          : 'bg-indigo-600 text-white hover:bg-indigo-700'
                      }`}
                    >
                      <BookCheck className="h-3.5 w-3.5" />
                      {activeConcept.spacedRepetition.exerciseCompleted
                        ? 'Exercise Completed (Click to Reopen)'
                        : 'Mark Exercise Complete'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Quiz Runner */
              <div className="space-y-4">
                {activeConcept.quizQuestions.map((q, qIdx) => {
                  const graded = quizFeedback?.results[qIdx];
                  return (
                    <div
                      key={q.id}
                      className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/50 p-4"
                    >
                      <div className="text-xs font-semibold text-slate-900">
                        {qIdx + 1}. {q.question}
                      </div>
                      <div className="space-y-1.5">
                        {q.options.map((opt, optIdx) => {
                          const picked = answers[qIdx] === optIdx;
                          let optionStyle =
                            'border-slate-200 bg-white hover:border-indigo-300';
                          if (graded) {
                            if (optIdx === q.correctIndex) {
                              optionStyle =
                                'border-teal-400 bg-teal-50 text-teal-900';
                            } else if (picked && !graded.isCorrect) {
                              optionStyle =
                                'border-rose-400 bg-rose-50 text-rose-900';
                            }
                          } else if (picked) {
                            optionStyle =
                              'border-indigo-500 bg-indigo-50 text-indigo-900';
                          }

                          return (
                            <label
                              key={optIdx}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition ${optionStyle}`}
                            >
                              <input
                                type="radio"
                                name={`q-${qIdx}`}
                                checked={picked}
                                onChange={() =>
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [qIdx]: optIdx,
                                  }))
                                }
                                className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span className="leading-relaxed">{opt}</span>
                            </label>
                          );
                        })}
                      </div>
                      {graded && (
                        <div
                          className={`rounded-md px-3 py-2 text-[11px] ${
                            graded.isCorrect
                              ? 'bg-teal-50 text-teal-800'
                              : 'bg-amber-50 text-amber-900'
                          }`}
                        >
                          <strong>
                            {graded.isCorrect ? 'Correct:' : 'Explanation:'}
                          </strong>{' '}
                          {graded.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}

                {quizFeedback && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900">
                    <div>
                      <strong>
                        Score: {quizFeedback.scorePercent}% ({quizFeedback.correct}/
                        {quizFeedback.total})
                      </strong>{' '}
                      — SM-2 updated with{' '}
                      <span className="font-mono font-semibold uppercase">
                        {quizFeedback.ratingApplied}
                      </span>{' '}
                      rating. Next review scheduled for{' '}
                      <span className="font-mono font-semibold">
                        {activeConcept.spacedRepetition.nextReviewDate}
                      </span>
                      .
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={submittingQuiz}
                    onClick={handleQuizSubmit}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {submittingQuiz
                      ? 'Grading & Updating SM-2...'
                      : 'Submit Quiz & Update Spaced Repetition'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
