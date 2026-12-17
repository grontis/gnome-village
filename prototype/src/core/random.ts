/** A seeded generator. The same seed always gives the same sequence. */
export interface Random {
  /** A whole number from 0 up to, but not including, `limit`. */
  int: (limit: number) => number;
  /** A shuffled copy. */
  shuffle: <T>(values: readonly T[]) => T[];
}

/**
 * Mulberry32. Every probe form comes from this exact sequence, and so does the
 * question list of a continued session, so changing it changes existing forms.
 */
export function createRandom(seed: number): Random {
  let position = seed >>> 0;

  function next(): number {
    position = (position + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(position ^ (position >>> 15), position | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  }

  const int = (limit: number) => Math.floor(next() * limit);

  function shuffle<T>(values: readonly T[]): T[] {
    const left = [...values];
    const shuffled: T[] = [];
    while (left.length > 0) shuffled.push(...left.splice(int(left.length), 1));
    return shuffled;
  }

  return { int, shuffle };
}
