import { hasEnoughDistractors } from './questions';
import type { Content, Goal, Overrides, Profile, ResolvedConfig } from './types';

export interface ResolveInput {
  goal_id: string;
  student_code: string;
  overrides: Overrides;
  /** False when the device has no on-device voice: prompts are then shown instead of spoken. */
  speech_available: boolean;
}

/** Defaults, then goal, then profile, then settings panel; later ones win. */
export function resolveConfig(
  content: Content,
  input: ResolveInput,
): { config: ResolvedConfig; config_version: string } {
  const goal = content.goals.find((g) => g.goal_id === input.goal_id);
  if (!goal) throw new Error(`There is no goal "${input.goal_id}".`);
  const profile = content.profiles.find((p) => p.student_code === input.student_code);
  if (!profile) throw new Error(`There is no student "${input.student_code}".`);

  const fromFiles = mergeFiles(content, goal, profile);
  const base = input.speech_available ? fromFiles : withoutSpeech(fromFiles);
  const config = applyOverrides(base, input.overrides);
  const hash = hashConfig(config);
  const prefix = hash === hashConfig(base) ? 'cfg' : 'custom';
  return { config, config_version: `${prefix}-${hash}` };
}

/** A short hash that does not depend on key order. Lowercase letters and digits only. */
export function hashConfig(config: ResolvedConfig): string {
  return hash53(canonicalJson(config)).toString(36);
}

/**
 * Why these overrides cannot be used with this base configuration, in plain words, or null.
 * Whether each single value is in range is the business of overridesSchema.
 */
export function checkOverrides(base: ResolvedConfig, overrides: Overrides): string | null {
  const config = applyOverrides(base, overrides);
  const choices = Math.max(config.choices_shown, config.display.choices);
  if (hasEnoughDistractors(config.items, config.distractor_pool, choices)) return null;
  return choices === 2
    ? 'Pick at least 2 letters.'
    : `There are too few letters for ${choices} choices. Pick at least ${choices} letters, or show fewer choices.`;
}

function mergeFiles({ defaults }: Content, goal: Goal, profile: Profile): ResolvedConfig {
  return {
    goal_id: goal.goal_id,
    skill_id: goal.skill_id,
    items: [...goal.items],
    distractor_pool: [...(goal.distractor_pool ?? goal.items)],
    choices_shown: goal.choices_shown ?? defaults.choices_shown,
    baseline: merge(defaults.baseline, goal.baseline),
    probe: merge(defaults.probe, goal.probe),
    mastery: merge(defaults.mastery, goal.mastery),
    play: merge(defaults.play, goal.play, profile.play),
    feedback: merge(defaults.feedback, profile.feedback),
    input: merge(defaults.input, profile.input),
    display: merge(defaults.display, profile.display),
    audio: merge(defaults.audio, profile.audio),
    game: profile.game ?? defaults.game,
  };
}

/** The same settings on a device that cannot speak. */
export function withoutSpeech(config: ResolvedConfig): ResolvedConfig {
  return { ...config, audio: { ...config.audio, prompts: false, feedback: false } };
}

function applyOverrides(base: ResolvedConfig, overrides: Overrides): ResolvedConfig {
  return {
    ...base,
    items: [...(overrides.items ?? base.items)],
    distractor_pool: [...(overrides.items ?? base.distractor_pool)],
    choices_shown: overrides.choices ?? base.choices_shown,
    baseline: merge(base.baseline, { trials_per_item: overrides.baseline_trials_per_item }),
    probe: merge(base.probe, { trials_per_item: overrides.trials_per_item }),
    play: merge(base.play, {
      questions_per_session: overrides.questions_per_session,
      hint_1_after: overrides.hint_1_after,
      hint_2_after: overrides.hint_2_after,
      light_after: overrides.light_after,
      show_letter: overrides.show_letter,
      choose_move: overrides.choose_move,
    }),
    feedback: merge(base.feedback, { pause_ms: overrides.pause_ms }),
    display: merge(base.display, {
      choices: overrides.choices,
      target_size: overrides.target_size,
    }),
    game: overrides.game ?? base.game,
  };
}

/** Later layers win. Only undefined means "not set": null is a value, and turns a hint off. */
function merge<T extends object>(base: T, ...layers: (Partial<T> | undefined)[]): T {
  const merged = { ...base };
  for (const layer of layers) {
    if (!layer) continue;
    for (const key of Object.keys(layer) as (keyof T)[]) {
      const value = layer[key];
      if (value !== undefined) merged[key] = value;
    }
  }
  return merged;
}

/** JSON with the keys of every object in order, so that equal settings give equal text. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const fields = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, field]) => `${JSON.stringify(key)}:${canonicalJson(field)}`);
    return `{${fields.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** cyrb53: 53 bits, the most that fit exactly in a number. Not for security. */
function hash53(text: string): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507);
  a ^= Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507);
  b ^= Math.imul(a ^ (a >>> 13), 3266489909);
  return (b & 0x1fffff) * 2 ** 32 + (a >>> 0);
}
