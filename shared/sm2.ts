import { ReviewRating, SpacedRepetitionState } from './types.js';

export type Sm2IntervalPreview = Record<ReviewRating, number>;

/**
 * Computes exact next SM-2 review intervals (in days) for all four ratings,
 * strictly enforcing Again < Hard < Good < Easy monotonically for any review state.
 */
export function computeNextSm2Intervals(
  state: Pick<
    SpacedRepetitionState,
    'repetitions' | 'intervalDays' | 'easeFactor'
  >,
): Sm2IntervalPreview {
  const reps = Math.max(0, state.repetitions);
  const prevInterval = Math.max(1, state.intervalDays || 1);
  const ease = Math.max(1.3, state.easeFactor || 2.5);

  const again = 1;

  let hard: number;
  let good: number;
  let easy: number;

  if (reps === 0) {
    hard = 2;
    good = 3;
    easy = 5;
  } else if (reps === 1) {
    hard = 4;
    good = 6;
    easy = 9;
  } else {
    const rawHard = Math.round(prevInterval * ease * 0.8);
    hard = Math.max(again + 1, rawHard);

    const rawGood = Math.round(prevInterval * ease);
    good = Math.max(hard + 1, rawGood);

    const rawEasy = Math.round(prevInterval * ease * 1.3);
    easy = Math.max(good + 1, rawEasy);
  }

  return { again, hard, good, easy };
}
