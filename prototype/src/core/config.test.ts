import { describe, expect, it } from 'vitest';
import { checkOverrides, hashConfig, resolveConfig, type ResolveInput } from './config';
import { resolvedConfigSchema } from './schema';
import { CONFIG, deepFreeze } from './testing';
import type { Content, Goal, Overrides, Profile } from './types';

const goal: Goal = {
  goal_id: 'g-001',
  skill_id: 'letters',
  items: ['A', 'B', 'C', 'D'],
  distractor_pool: null,
};
const profile: Profile = { student_code: 'S-001', goal_ids: ['g-001'] };

function contentWith(parts: { goal?: Partial<Goal>; profile?: Partial<Profile> } = {}): Content {
  return deepFreeze({
    defaults: {
      choices_shown: 3,
      baseline: { trials_per_item: 10 },
      probe: { trials_per_item: 2, form_seed: 1 },
      mastery: { accuracy: 0.8, consecutive_probes: 3 },
      play: { questions_per_session: 8, hint_1_after: 1, hint_2_after: 2, light_after: 3, show_letter: true, choose_move: true },
      feedback: { advance: 'auto', pause_ms: 1500 },
      input: { uses_switch: false, repeat_guard_ms: 300 },
      display: { choices: 3, target_size: 'large', motion: 'full' },
      audio: { prompts: true, feedback: true, volume: 1 },
      game: 'gnome-village',
    },
    phrases: { correct: 'Yes', try_again: 'Again', neutral: 'Thanks', choose_move: 'Choose', finished: 'Done' },
    skills: [],
    goals: [{ ...goal, ...parts.goal }],
    profiles: [{ ...profile, ...parts.profile }],
  });
}

function resolve(content: Content, input: Partial<ResolveInput> = {}) {
  return resolveConfig(content, {
    goal_id: 'g-001',
    student_code: 'S-001',
    overrides: {},
    speech_available: true,
    ...input,
  });
}

describe('resolveConfig', () => {
  it('uses the defaults for whatever the goal and profile leave out', () => {
    // The shared CONFIG keeps the short baseline and spoken-only prompts that most tests want.
    expect(resolve(contentWith()).config).toEqual({
      ...CONFIG,
      baseline: { trials_per_item: 10 },
      play: { ...CONFIG.play, show_letter: true, choose_move: true },
    });
  });

  it('lets each layer win over the one before, field by field', () => {
    const content = contentWith({
      goal: { play: { light_after: 5, hint_1_after: 3 }, mastery: { accuracy: 0.9 } },
      profile: { play: { hint_1_after: 4 } },
    });
    expect(resolve(content).config.play).toEqual({
      questions_per_session: 8, hint_1_after: 4, hint_2_after: 2, light_after: 5, show_letter: true, choose_move: true,
    });
    expect(resolve(content).config.mastery).toEqual({ accuracy: 0.9, consecutive_probes: 3 });
    expect(resolve(content, { overrides: { hint_1_after: 5 } }).config.play.hint_1_after).toBe(5);
  });

  it('keeps null as "off", and does not let a missing value replace anything', () => {
    const content = contentWith({ profile: { play: { hint_1_after: null, hint_2_after: undefined } } });
    expect(resolve(content).config.play).toMatchObject({ hint_1_after: null, hint_2_after: 2 });
    const overrides: Overrides = { hint_2_after: null, light_after: undefined };
    expect(resolve(content, { overrides }).config.play).toMatchObject({ hint_2_after: null, light_after: 3 });
  });

  it('lets the profile decide choices in play only, and the panel in both', () => {
    const content = contentWith({
      goal: { choices_shown: 3 },
      profile: { display: { choices: 2 } },
    });
    const fromFiles = resolve(content).config;
    expect([fromFiles.choices_shown, fromFiles.display.choices]).toEqual([3, 2]);
    const fromPanel = resolve(content, { overrides: { choices: 2 } }).config;
    expect([fromPanel.choices_shown, fromPanel.display.choices]).toEqual([2, 2]);
  });

  it('takes wrong choices from the goal pool, the goal items, or the letters set in the panel', () => {
    expect(resolve(contentWith()).config.distractor_pool).toEqual(['A', 'B', 'C', 'D']);
    const content = contentWith({ goal: { distractor_pool: ['E', 'F', 'G'] } });
    expect(resolve(content).config.distractor_pool).toEqual(['E', 'F', 'G']);
    const changed = resolve(content, { overrides: { items: ['X', 'Y', 'Z'] } }).config;
    expect(changed.items).toEqual(['X', 'Y', 'Z']);
    expect(changed.distractor_pool).toEqual(['X', 'Y', 'Z']);
  });

  it('puts every panel setting in its place', () => {
    const overrides: Required<Overrides> = {
      items: ['X', 'Y', 'Z'],
      choices: 2,
      baseline_trials_per_item: 7,
      trials_per_item: 5,
      questions_per_session: 30,
      hint_1_after: 4,
      hint_2_after: null,
      light_after: 10,
      show_letter: false,
      choose_move: false,
      pause_ms: 5000,
      target_size: 'standard',
      game: 'plain',
    };
    const { config } = resolve(contentWith(), { overrides });
    expect(config).toEqual({
      ...CONFIG,
      items: ['X', 'Y', 'Z'],
      distractor_pool: ['X', 'Y', 'Z'],
      choices_shown: 2,
      baseline: { trials_per_item: 7 },
      probe: { trials_per_item: 5, form_seed: 1 },
      play: {
        questions_per_session: 30, hint_1_after: 4, hint_2_after: null, light_after: 10, show_letter: false,
        choose_move: false,
      },
      feedback: { advance: 'auto', pause_ms: 5000 },
      display: { choices: 2, target_size: 'standard', motion: 'full' },
      game: 'plain',
    });
    expect(resolvedConfigSchema.safeParse(config).success).toBe(true);
  });

  it('turns audio off when there is no on-device voice, without calling that a custom setting', () => {
    const { config, config_version } = resolve(contentWith(), { speech_available: false });
    expect(config.audio).toEqual({ prompts: false, feedback: false, volume: 1 });
    expect(config_version).toMatch(/^cfg-/);
    expect(config_version).not.toBe(resolve(contentWith()).config_version);
    const custom = resolve(contentWith(), { speech_available: false, overrides: { light_after: 9 } });
    expect(custom.config_version).toMatch(/^custom-/);
  });

  it('calls a version custom only when the panel made a difference', () => {
    const plain = resolve(contentWith());
    expect(plain.config_version).toBe(`cfg-${hashConfig(plain.config)}`);
    expect(resolve(contentWith(), { overrides: { light_after: 3 } }).config_version).toBe(plain.config_version);
    const changed = resolve(contentWith(), { overrides: { light_after: 4 } });
    expect(changed.config_version).toBe(`custom-${hashConfig(changed.config)}`);
  });

  it('says which goal or student does not exist', () => {
    expect(() => resolve(contentWith(), { goal_id: 'g-404' })).toThrow('no goal "g-404"');
    expect(() => resolve(contentWith(), { student_code: 'S-404' })).toThrow('no student "S-404"');
  });
});

describe('hashConfig', () => {
  it('does not depend on the order of the keys', () => {
    const reversed = Object.fromEntries(
      Object.entries(CONFIG)
        .reverse()
        .map(([key, value]) => [
          key,
          typeof value === 'object' && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).reverse())
            : value,
        ]),
    ) as typeof CONFIG;
    expect(Object.keys(reversed)).not.toEqual(Object.keys(CONFIG));
    expect(hashConfig(reversed)).toBe(hashConfig(CONFIG));
  });

  it('does depend on every value and on the order of lists', () => {
    const variants = [
      CONFIG,
      { ...CONFIG, goal_id: 'g-002' },
      { ...CONFIG, items: ['B', 'A', 'C', 'D'] },
      { ...CONFIG, audio: { ...CONFIG.audio, volume: 0.9 } },
      { ...CONFIG, play: { ...CONFIG.play, hint_1_after: null } },
    ];
    expect(new Set(variants.map(hashConfig)).size).toBe(variants.length);
  });

  it('is short, plain, and uses more than 32 bits', () => {
    const hashes = Array.from({ length: 2000 }, (_, form_seed) =>
      hashConfig({ ...CONFIG, probe: { ...CONFIG.probe, form_seed } }),
    );
    expect(new Set(hashes).size).toBe(2000);
    for (const hash of hashes) expect(hash).toMatch(/^[0-9a-z]{1,11}$/);
    const values = hashes.map((hash) => Number.parseInt(hash, 36));
    expect(Math.max(...values)).toBeGreaterThan(2 ** 52);
    expect(Math.max(...values)).toBeLessThan(2 ** 53);
  });
});

describe('checkOverrides', () => {
  it('accepts anything with enough letters', () => {
    expect(checkOverrides(CONFIG, {})).toBeNull();
    expect(checkOverrides(CONFIG, { items: ['A', 'B', 'C'] })).toBeNull();
    expect(checkOverrides(CONFIG, { items: ['A', 'B'], choices: 2 })).toBeNull();
  });

  it('explains when there are fewer letters than choices', () => {
    expect(checkOverrides(CONFIG, { items: ['A', 'B'] })).toMatch(/too few letters for 3 choices/);
    expect(checkOverrides(CONFIG, { items: ['A'], choices: 2 })).toBe('Pick at least 2 letters.');
    expect(checkOverrides(CONFIG, { items: [], choices: 2 })).toBe('Pick at least 2 letters.');
  });

  it('looks at baseline and probe as well as play', () => {
    const base = { ...CONFIG, display: { ...CONFIG.display, choices: 2 as const } };
    expect(checkOverrides(base, { items: ['A', 'B'] })).toMatch(/3 choices/);
  });
});
