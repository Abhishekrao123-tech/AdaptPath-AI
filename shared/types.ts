export type ConceptCategory =
  | 'Foundational'
  | 'Production-Critical'
  | 'On-the-Job / Deep-Dive';

export type MasteryStatus =
  | 'Not Started'
  | 'In Progress'
  | 'Due for Review'
  | 'Mastered';

export type ReviewRating = 'again' | 'hard' | 'good' | 'easy';

export type LlmProviderMode = 'gemini' | 'groq' | 'deterministic';

export type PersistenceMode = 'supabase' | 'local-file';

export interface ResourceChunk {
  id: string;
  fileName: string;
  reference: string;
  heading: string;
  content: string;
}

export interface QaCitation {
  fileName: string;
  reference: string;
  heading: string;
  snippet: string;
  score: number;
}

export interface QaResponse {
  question: string;
  answer: string;
  mode: LlmProviderMode;
  grounded: boolean;
  citations: QaCitation[];
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  provider: 'supabase' | 'local';
}

export interface SourceCitation {
  fileName: string;
  fileType: string;
  reference: string; // e.g., "Slide 4", "Lines 18-64", "Section: Settlement Retries"
  snippet: string;
  isDeduplicatedMerge?: boolean;
  mergedNote?: string;
}

export interface HandsOnExercise {
  title: string;
  prompt: string;
  language: string;
  starterCode: string;
  checklist: string[];
  expectedOutcome: string;
  referenceSolution: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface SpacedRepetitionState {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewDate: string; // YYYY-MM-DD
  lastReviewedDate: string | null;
  masteryStatus: MasteryStatus;
  lastQuizScore: number | null; // 0 to 100
  exerciseCompleted: boolean;
  exerciseNotes: string;
  reviewHistory: Array<{
    date: string;
    rating: ReviewRating;
    intervalDays: number;
    source: 'review' | 'quiz';
  }>;
}

export interface Concept {
  id: string;
  title: string;
  summary: string;
  category: ConceptCategory;
  estimatedMinutes: number;
  prerequisites: string[]; // Concept IDs
  sourceCitations: SourceCitation[];
  tags: string[];
  handsOnExercise: HandsOnExercise;
  quizQuestions: QuizQuestion[];
  spacedRepetition: SpacedRepetitionState;
}

export interface IngestedFileManifest {
  id: string;
  fileName: string;
  extension: string;
  sizeBytes: number;
  extractedChars: number;
  sectionCount: number;
  rawEstimatedMinutes: number;
  status: 'parsed' | 'partial' | 'empty' | 'error';
  statusMessage: string;
  preview: string;
}

export interface DeduplicationMergeEntry {
  mergedChunkTitle: string;
  sourceFile: string;
  targetConceptId: string;
  targetConceptTitle: string;
  similarityScore: number; // 0 to 1
  reason: string;
}

export interface IngestionStats {
  rawFilesIngested: number;
  totalRawChunks: number;
  redundantChunksMerged: number;
  deduplicationPercent: number;
  totalRawEstimatedHours: number;
  structuredEstimatedHours: number;
  timeSavedHours: number;
  timeSavedPercent: number;
  uniqueConceptsExtracted: number;
  extractionEngine: 'llm+deterministic' | 'deterministic-nlp';
  llmProvider?: LlmProviderMode;
  cycleBrokenCount: number;
  merges: DeduplicationMergeEntry[];
}

export interface TimeConstraints {
  initialWeeks: number; // 1 to 8
  initialHoursPerWeek: number; // 3 to 40
  ojtHoursPerWeek: number; // 1 to 15
  weekCapacityOverrides: Record<number, number>; // weekNumber (1-based) -> hours
  pinnedConceptIds: string[]; // prioritized into Initial Onboarding when feasible
}

export interface ScheduledConceptItem {
  conceptId: string;
  title: string;
  category: ConceptCategory;
  estimatedMinutes: number;
  phase: 'initial' | 'ojt';
  weekNumber: number; // 1..initialWeeks for initial, 1..M for ojt
  deferralReason?:
    | 'OJT Deep-Dive'
    | 'Time Budget Capacity'
    | 'Prerequisite Deferred to OJT'
    | null;
  pinned?: boolean;
}

export interface WeekAllocation {
  phase: 'initial' | 'ojt';
  weekNumber: number;
  label: string;
  capacityMinutes: number;
  allocatedMinutes: number;
  utilizationPercent: number;
  overloaded: boolean;
  completed: boolean;
  items: ScheduledConceptItem[];
}

export interface ScheduleWarning {
  id: string;
  severity: 'warning' | 'info' | 'critical';
  title: string;
  message: string;
  affectedConceptIds?: string[];
}

export interface TrainingSchedule {
  initialWeeks: WeekAllocation[];
  ojtWeeks: WeekAllocation[];
  topologicalOrder: string[];
  criticalPathMinutes: number;
  initialCapacityMinutes: number;
  initialAllocatedMinutes: number;
  ojtAllocatedMinutes: number;
  readinessScore: number; // 0..100 (% of Foundational + Production-Critical in Phase 1)
  deferredCriticalCount: number;
  warnings: ScheduleWarning[];
}

export interface WorkspaceState {
  id: string;
  ownerId?: string;
  datasetName: string;
  datasetDescription: string;
  presetId: string | null;
  currentDate: string; // YYYY-MM-DD simulated clock
  lastUpdated: string;
  files: IngestedFileManifest[];
  ingestionStats: IngestionStats;
  concepts: Concept[];
  resourceChunks?: ResourceChunk[];
  constraints: TimeConstraints;
  schedule: TrainingSchedule;
  completedWeekNumbers: number[]; // Phase 1 weeks marked completed
  persistenceMode?: PersistenceMode;
}
