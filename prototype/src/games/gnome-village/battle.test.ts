import { describe, expect, it } from 'vitest';
import { battleAt } from './battle';

/** How many sparks each move of a session takes. */
function moveSizes(total: number): number[] {
  const sizes: number[] = [];
  for (let done = 0; done < total; done += 1) {
    const { movesDone, needed } = battleAt(done, total);
    sizes[movesDone] = needed;
  }
  return sizes;
}

describe('battleAt', () => {
  it('makes three moves in the default session of 8 questions', () => {
    expect(moveSizes(8)).toEqual([2, 3, 3]);
    expect(battleAt(0, 8)).toEqual({ moves: 3, movesDone: 0, charge: 0, needed: 2 });
    expect(battleAt(1, 8)).toEqual({ moves: 3, movesDone: 0, charge: 1, needed: 2 });
    expect(battleAt(2, 8)).toEqual({ moves: 3, movesDone: 1, charge: 0, needed: 3 });
  });

  // The lengths that the settings allow.
  it.each(Array.from({ length: 27 }, (_, index) => index + 4))('shares out %i questions', (total) => {
    const sizes = moveSizes(total);
    expect(sizes.every((size) => size === 2 || size === 3)).toBe(true);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(total);
    expect(battleAt(total - 1, total).movesDone).toBe(sizes.length - 1);
    expect(battleAt(total, total)).toEqual({ moves: sizes.length, movesDone: sizes.length, charge: 0, needed: 0 });
  });
});
