import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildQuestions } from './questions';
import { CONFIG, withPlay } from './testing';
import type { ChoiceCount, Question, ResolvedConfig } from './types';

const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const seeds = fc.integer({ min: 0, max: 0xffffffff });
const choiceCounts = fc.constantFrom<ChoiceCount>(2, 3);

/** Any configuration that can be built, with the goal's own items as wrong choices. */
const configs = fc
  .record({
    items: fc.shuffledSubarray(ALPHABET, { minLength: 2, maxLength: 26 }),
    probeChoices: choiceCounts,
    playChoices: choiceCounts,
    trials_per_item: fc.integer({ min: 1, max: 5 }),
    form_seed: seeds,
    questions_per_session: fc.integer({ min: 4, max: 30 }),
  })
  .filter(({ items, probeChoices, playChoices }) => items.length >= Math.max(probeChoices, playChoices))
  .map(
    ({ items, probeChoices, playChoices, trials_per_item, form_seed, questions_per_session }): ResolvedConfig => ({
      ...withPlay({ questions_per_session }),
      items,
      distractor_pool: items,
      choices_shown: probeChoices,
      baseline: { trials_per_item },
      probe: { trials_per_item, form_seed },
      display: { ...CONFIG.display, choices: playChoices },
    }),
  );
const types = fc.constantFrom('baseline', 'probe', 'play');

function spread(counts: Iterable<number>): number {
  const all = [...counts];
  return Math.max(...all) - Math.min(...all);
}

function countBy<T>(values: readonly T[], keys: readonly T[]): Map<T, number> {
  const counts = new Map(keys.map((key) => [key, 0]));
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

const itemsOf = (questions: Question[]) => questions.map((q) => q.item_id);
const positionsOf = (questions: Question[]) => questions.map((q) => q.correct_position);

describe('buildQuestions', () => {
  it('asks every item trials_per_item times in baseline and probe', () => {
    const questions = buildQuestions(CONFIG, 'probe', 0);
    expect(questions).toHaveLength(8);
    expect([...countBy(itemsOf(questions), CONFIG.items).values()]).toEqual([2, 2, 2, 2]);
  });

  it('gives the baseline its own length, and starts it with the same letters as the probe', () => {
    const config = { ...CONFIG, baseline: { trials_per_item: 10 } };
    const baseline = itemsOf(buildQuestions(config, 'baseline', 0));
    const probe = itemsOf(buildQuestions(config, 'probe', 0));
    expect(baseline).toHaveLength(40);
    expect(probe).toHaveLength(8);
    expect(baseline.slice(0, 8)).toEqual(probe);
  });

  it('gives play its own length and number of choices', () => {
    const config = withPlay({ questions_per_session: 6 });
    config.display = { ...config.display, choices: 2 };
    const play = buildQuestions(config, 'play', 5);
    expect(play).toHaveLength(6);
    expect(play.every((q) => q.choices.length === 2)).toBe(true);
    expect(buildQuestions(config, 'probe', 5).every((q) => q.choices.length === 3)).toBe(true);
  });

  it('gives baseline and probe the same form whatever the seed', () => {
    fc.assert(
      fc.property(configs, seeds, seeds, (config, a, b) => {
        expect(buildQuestions(config, 'baseline', a)).toEqual(buildQuestions(config, 'probe', b));
      }),
    );
  });

  it('gives a different form for a different form_seed', () => {
    const other = { ...CONFIG, probe: { ...CONFIG.probe, form_seed: 2 } };
    expect(buildQuestions(other, 'probe', 0)).not.toEqual(buildQuestions(CONFIG, 'probe', 0));
  });

  it('gives the same play list for the same seed, and other lists for other seeds', () => {
    fc.assert(
      fc.property(configs, seeds, (config, seed) => {
        expect(buildQuestions(config, 'play', seed)).toEqual(buildQuestions(config, 'play', seed));
      }),
    );
    const lists = new Set(
      Array.from({ length: 50 }, (_, seed) => JSON.stringify(buildQuestions(CONFIG, 'play', seed))),
    );
    expect(lists.size).toBe(50);
  });

  // Students' probe results are only comparable while the form stays the same,
  // and an interrupted session rebuilds its list from the seed.
  it('keeps the default probe form unchanged between versions of the app', () => {
    const form = buildQuestions(CONFIG, 'probe', 0).map((q) => `${q.item_id}:${q.choices.join('')}`);
    expect(form).toMatchInlineSnapshot(`
      [
        "C:BCD",
        "D:ADC",
        "A:ACD",
        "B:ABC",
        "D:BAD",
        "B:BAD",
        "A:DBA",
        "C:CBD",
      ]
    `);
  });

  it('builds lists out of blocks that hold every item once', () => {
    fc.assert(
      fc.property(configs, types, seeds, (config, type, seed) => {
        const order = itemsOf(buildQuestions(config, type, seed));
        for (let start = 0; start < order.length; start += config.items.length) {
          const block = order.slice(start, start + config.items.length);
          expect(new Set(block).size).toBe(block.length);
          expect(config.items).toEqual(expect.arrayContaining(block));
        }
      }),
    );
  });

  it('never asks the same item twice in a row', () => {
    fc.assert(
      fc.property(configs, types, seeds, (config, type, seed) => {
        const order = itemsOf(buildQuestions(config, type, seed));
        order.slice(1).forEach((item, index) => expect(item).not.toBe(order[index]));
      }),
    );
  });

  it('makes each position right equally often, give or take one', () => {
    fc.assert(
      fc.property(configs, types, seeds, (config, type, seed) => {
        const questions = buildQuestions(config, type, seed);
        const choiceCount = type === 'play' ? config.display.choices : config.choices_shown;
        const places = Array.from({ length: choiceCount }, (_, position) => position);
        expect(spread(countBy(positionsOf(questions), places).values())).toBeLessThanOrEqual(1);
      }),
    );
  });

  it('does not settle into a pattern of positions', () => {
    const sequences = Array.from({ length: 200 }, (_, seed) =>
      positionsOf(buildQuestions(CONFIG, 'play', seed)),
    );
    expect(new Set(sequences.map(String)).size).toBeGreaterThan(100);
    const cycling = sequences.filter((seq) => seq.slice(3).every((position, i) => position === seq[i]));
    expect(cycling.length).toBeLessThan(10);
    // No position is favoured for the first question.
    for (const count of countBy(sequences.map((seq) => seq[0]), [0, 1, 2]).values()) {
      expect(count).toBeGreaterThan(40);
    }
  });

  it('shows the answer where it says, among different wrong choices from the pool', () => {
    fc.assert(
      fc.property(configs, types, seeds, (config, type, seed) => {
        for (const { item_id, choices, correct_position } of buildQuestions(config, type, seed)) {
          expect(choices[correct_position]).toBe(item_id);
          expect(new Set(choices).size).toBe(choices.length);
          expect(config.distractor_pool).toEqual(expect.arrayContaining([...choices]));
        }
      }),
    );
  });

  it('takes wrong choices from distractor_pool even if they are not being asked', () => {
    const config = { ...CONFIG, items: ['E', 'M'], distractor_pool: ['F', 'W', 'E'] };
    const wrong = buildQuestions(config, 'probe', 0).flatMap((q) => q.choices.filter((c) => c !== q.item_id));
    expect(wrong).toContain('F');
    expect(wrong).toContain('W');
    expect(wrong).not.toContain('M');
  });

  it('uses every wrong choice about equally often', () => {
    fc.assert(
      fc.property(configs, seeds, (config, seed) => {
        const wrong = buildQuestions(config, 'play', seed).flatMap((q) =>
          q.choices.filter((choice) => choice !== q.item_id),
        );
        expect(spread(countBy(wrong, config.items).values())).toBeLessThanOrEqual(2);
      }),
    );
  });

  it('puts wrong choices on either side of each other', () => {
    const config = { ...CONFIG, items: ['A', 'B', 'C'], distractor_pool: ['A', 'B', 'C'] };
    const layouts = Array.from({ length: 40 }, (_, seed) => buildQuestions(config, 'play', seed))
      .flat()
      .filter((q) => q.item_id === 'A')
      .map((q) => q.choices.filter((choice) => choice !== 'A').join(''));
    expect(new Set(layouts)).toEqual(new Set(['BC', 'CB']));
  });

  it('repeats an item only when there is no other', () => {
    const config = { ...CONFIG, items: ['A'], distractor_pool: ['A', 'B', 'C'] };
    expect(itemsOf(buildQuestions(config, 'probe', 0))).toEqual(['A', 'A']);
  });

  it('refuses a configuration with too few letters', () => {
    const config: ResolvedConfig = {
      ...CONFIG,
      items: ['A', 'B'],
      distractor_pool: ['A', 'B'],
      display: { ...CONFIG.display, choices: 2 },
    };
    expect(() => buildQuestions(config, 'probe', 0)).toThrow('too few letters to show 3 choices');
    expect(buildQuestions(config, 'play', 0)).toHaveLength(8);
    expect(() => buildQuestions({ ...config, items: [] }, 'play', 0)).toThrow('too few letters');
  });
});
