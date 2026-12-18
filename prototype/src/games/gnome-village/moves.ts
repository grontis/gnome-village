import type { AssetName } from './assets';

export interface Move {
  id: string;
  label: string;
  /** On the button. */
  picture: AssetName;
  /** Between the hero and the creature. */
  effect: AssetName;
}

const MOVES: readonly Move[] = [
  { id: 'light', label: 'Light beam', picture: 'move.light', effect: 'beam' },
  { id: 'wind', label: 'Wind gust', picture: 'move.wind', effect: 'gust' },
  { id: 'stars', label: 'Star shower', picture: 'move.stars', effect: 'star.shower' },
];

/**
 * As many moves as there are letters to choose from, so that choosing one takes no more scanning than
 * an answer. Always the same ones in the same order.
 */
export function movesFor(choices: number): readonly Move[] {
  return MOVES.slice(0, choices);
}
