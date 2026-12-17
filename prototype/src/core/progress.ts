import type { PlayProgress, TrialEvent } from './types';

export const NO_PROGRESS: PlayProgress = { counts: {}, lit: [] };

/** Right the first time, with no hint. Session accuracy and lit letters both count only these. */
export function isUnaidedCorrect(
  trial: Pick<TrialEvent, 'correct' | 'retry_count' | 'prompt_level'>,
): boolean {
  return trial.correct && trial.retry_count === 0 && trial.prompt_level === 0;
}

/** Play progress after one more response in a play session. */
export function addTrial(progress: PlayProgress, trial: TrialEvent, lightAfter: number): PlayProgress {
  if (!isUnaidedCorrect(trial)) return progress;
  const count = (progress.counts[trial.item_id] ?? 0) + 1;
  return lightEarned({ ...progress, counts: { ...progress.counts, [trial.item_id]: count } }, lightAfter);
}

/**
 * Lights every letter that already has enough correct answers. A play session starts with this,
 * because its light_after may be lower than the one before.
 */
export function lightEarned({ counts, lit }: PlayProgress, lightAfter: number): PlayProgress {
  const earned = Object.keys(counts).filter((id) => (counts[id] ?? 0) >= lightAfter && !lit.includes(id));
  return { counts, lit: [...lit, ...earned] };
}
