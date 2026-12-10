import { computeNextSm2Intervals } from '../shared/sm2.js';
import { Concept, ReviewRating, SpacedRepetitionState } from '../shared/types.js';

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function compareIsoDates(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function createInitialSpacedRepetitionState(
  currentDate: string,
  offsetDays = 1,
): SpacedRepetitionState {
  return {
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    nextReviewDate: addDays(currentDate, Math.max(1, offsetDays)),
    lastReviewedDate: null,
    masteryStatus: 'Not Started',
    lastQuizScore: null,
    exerciseCompleted: false,
    exerciseNotes: '',
    reviewHistory: [],
  };
}

function ratingToQuality(rating: ReviewRating): number {
  switch (rating) {
    case 'again':
      return 1;
    case 'hard':
      return 3;
    case 'good':
      return 4;
    case 'easy':
      return 5;
  }
}

export function quizScoreToRating(scorePercent: number): ReviewRating {
  if (scorePercent >= 90) return 'easy';
  if (scorePercent >= 70) return 'good';
  if (scorePercent >= 50) return 'hard';
  return 'again';
}

export function applySm2Review(
  state: SpacedRepetitionState,
  rating: ReviewRating,
  currentDate: string,
  source: 'review' | 'quiz' = 'review',
  quizScore?: number,
): SpacedRepetitionState {
  const quality = ratingToQuality(rating);
  const intervals = computeNextSm2Intervals(state);
  const intervalDays = intervals[rating];

  const repetitions = rating === 'again' ? 0 : state.repetitions + 1;

  let easeFactor =
    state.easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  easeFactor = Math.max(1.3, Math.round(easeFactor * 100) / 100);

  const nextReviewDate = addDays(currentDate, intervalDays);

  let masteryStatus: SpacedRepetitionState['masteryStatus'] = 'In Progress';
  if (repetitions >= 2 && intervalDays >= 6 && rating !== 'again') {
    masteryStatus = 'Mastered';
  }

  return {
    ...state,
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewDate,
    lastReviewedDate: currentDate,
    masteryStatus,
    lastQuizScore: quizScore !== undefined ? quizScore : state.lastQuizScore,
    reviewHistory: [
      ...state.reviewHistory,
      {
        date: currentDate,
        rating,
        intervalDays,
        source,
      },
    ],
  };
}

export function refreshDueStatuses(
  concepts: Concept[],
  currentDate: string,
): Concept[] {
  return concepts.map((concept) => {
    const sr = concept.spacedRepetition;
    const hasReviewHistory = sr.repetitions > 0 || sr.lastReviewedDate !== null;

    if (!hasReviewHistory) {
      // Untouched or exercise-only concepts stay Not Started / In Progress — never Due for Review before first review
      const status =
        sr.exerciseCompleted || sr.lastQuizScore !== null
          ? 'In Progress'
          : 'Not Started';
      if (sr.masteryStatus === status) return concept;
      return {
        ...concept,
        spacedRepetition: {
          ...sr,
          masteryStatus: status,
        },
      };
    }

    const isDue = compareIsoDates(sr.nextReviewDate, currentDate) <= 0;
    if (isDue) {
      return {
        ...concept,
        spacedRepetition: {
          ...sr,
          masteryStatus: 'Due for Review',
        },
      };
    }

    const restoredStatus =
      sr.repetitions >= 2 && sr.intervalDays >= 6 ? 'Mastered' : 'In Progress';
    return {
      ...concept,
      spacedRepetition: {
        ...sr,
        masteryStatus: restoredStatus,
      },
    };
  });
}
