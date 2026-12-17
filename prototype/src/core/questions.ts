import { createRandom, type Random } from './random';
import type { Question, ResolvedConfig, SessionType } from './types';

/** Whether every item can be shown with `choices - 1` different wrong choices. */
export function hasEnoughDistractors(
  items: readonly string[],
  pool: readonly string[],
  choices: number,
): boolean {
  const distinct = [...new Set(pool)];
  return (
    items.length > 0 &&
    items.every((item) => distinct.filter((other) => other !== item).length >= choices - 1)
  );
}

function questionCount(config: ResolvedConfig, type: SessionType): number {
  if (type === 'play') return config.play.questions_per_session;
  return config.items.length * config[type].trials_per_item;
}

/** The same configuration, session type and seed always give the same list. */
export function buildQuestions(config: ResolvedConfig, type: SessionType, seed: number): Question[] {
  const isPlay = type === 'play';
  const choiceCount = isPlay ? config.display.choices : config.choices_shown;
  if (!hasEnoughDistractors(config.items, config.distractor_pool, choiceCount)) {
    throw new Error(`Goal "${config.goal_id}" has too few letters to show ${choiceCount} choices.`);
  }

  const random = createRandom(isPlay ? seed : config.probe.form_seed);
  const total = questionCount(config, type);
  const order = itemOrder(config.items, total, random);
  const positions = balancedPositions(total, choiceCount, random);
  const drawDistractors = distractorDrawer(config.distractor_pool, choiceCount - 1, random);

  return order.map((item_id, index) => {
    const correct_position = positions[index] ?? 0;
    const choices = drawDistractors(item_id);
    choices.splice(correct_position, 0, item_id);
    return { item_id, choices, correct_position };
  });
}

/** Shuffled blocks of every item, cut to length, with no item twice in a row. */
function itemOrder(items: readonly string[], total: number, random: Random): string[] {
  const order: string[] = [];
  while (order.length < total) {
    const previous = order.at(-1);
    const canStart = items.length > 1 ? items.filter((item) => item !== previous) : items;
    const first = random.shuffle(canStart).slice(0, 1);
    order.push(...first, ...random.shuffle(items.filter((item) => !first.includes(item))));
  }
  return order.slice(0, total);
}

/** Each position equally often, give or take one. Which ones get the extra is random too. */
function balancedPositions(total: number, choiceCount: number, random: Random): number[] {
  const order = random.shuffle(Array.from({ length: choiceCount }, (_, position) => position));
  return random.shuffle(Array.from({ length: total }, (_, index) => order[index % choiceCount] ?? 0));
}

/** Draws the least used wrong choices each time, so that none turns up more than its share. */
function distractorDrawer(
  pool: readonly string[],
  count: number,
  random: Random,
): (answer: string) => string[] {
  const timesUsed = new Map<string, number>(pool.map((item) => [item, 0]));
  const uses = (item: string) => timesUsed.get(item) ?? 0;

  return (answer) => {
    const candidates = random.shuffle([...timesUsed.keys()].filter((item) => item !== answer));
    const chosen = candidates.sort((a, b) => uses(a) - uses(b)).slice(0, count);
    for (const item of chosen) timesUsed.set(item, uses(item) + 1);
    // Shuffled again, or the least used one would always be on the left.
    return random.shuffle(chosen);
  };
}
