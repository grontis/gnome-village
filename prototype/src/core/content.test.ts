import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { parseContent } from './content';
import { buildQuestions } from './questions';
import { CONFIG } from './testing';
import type { ContentProblem, Goal } from './types';

const DEFAULTS = 'content/defaults.json';
const PHRASES = 'content/phrases.json';
const SKILL = 'content/skills/letters.json';
const GOAL = 'content/goals/g-001.json';
const PROFILE = 'content/profiles/S-001.json';

const good = {
  [DEFAULTS]: {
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
  [PHRASES]: { correct: 'Yes', try_again: 'Again', neutral: 'Thanks', choose_move: 'Choose', finished: 'Done' },
  [SKILL]: {
    skill_id: 'letters',
    name: 'Letters',
    items: ['A', 'B', 'C', 'D'].map((id) => ({ item_id: id, label: id, spoken: `Tap ${id}.` })),
  },
  [GOAL]: {
    goal_id: 'g-001',
    skill_id: 'letters',
    items: ['A', 'B', 'C'],
    distractor_pool: null,
  },
  [PROFILE]: { student_code: 'S-001', goal_ids: ['g-001'] },
};

/** The good files with some replaced. `undefined` removes a file, and a string is used as raw text. */
function parse(changes: Record<string, unknown> = {}) {
  const files: Record<string, string> = {};
  for (const [path, value] of Object.entries({ ...good, ...changes })) {
    if (value !== undefined) files[path] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  return parseContent(files);
}

function problemsOf(changes: Record<string, unknown>): ContentProblem[] {
  const result = parse(changes);
  return result.ok ? [] : result.problems;
}

const places = (problems: ContentProblem[]) => problems.map(({ file, field }) => `${file} ${field}`.trim());

describe('parseContent', () => {
  it('accepts the files shipped with the app', () => {
    const files = Object.fromEntries(
      readdirSync('content', { recursive: true, encoding: 'utf8' })
        .filter((path) => path.endsWith('.json'))
        .map((path) => [`content/${path.replaceAll('\\', '/')}`, readFileSync(join('content', path), 'utf8')]),
    );
    expect(parseContent(files)).toMatchObject({ ok: true });
  });

  it('ships two goals for S-001 whose probes do not have the same answer positions', () => {
    const positions = ['g-001', 'g-002'].map((id) => {
      const { items, probe } = JSON.parse(readFileSync(`content/goals/${id}.json`, 'utf8')) as Goal;
      const config = { ...CONFIG, items, distractor_pool: items, probe: { ...CONFIG.probe, ...probe } };
      return buildQuestions(config, 'probe', 0).map((question) => question.correct_position);
    });
    expect(positions[0]).not.toEqual(positions[1]);
  });

  it('returns the content by kind', () => {
    const result = parse();
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expect(result.content.skills[0]?.skill_id).toBe('letters');
    expect(result.content.goals[0]?.goal_id).toBe('g-001');
    expect(result.content.defaults.play.light_after).toBe(3);
    expect(result.content.phrases.neutral).toBe('Thanks');
  });

  it('accepts paths that start with a slash', () => {
    const files = Object.fromEntries(
      Object.entries(good).map(([path, value]) => [`/${path}`, JSON.stringify(value)]),
    );
    expect(parseContent(files).ok).toBe(true);
  });

  it('names the file when the JSON is broken, and does not call that file missing', () => {
    const problems = problemsOf({ [GOAL]: '{ "goal_id": ', [SKILL]: 'nope' });
    expect(places(problems)).toEqual([SKILL, GOAL]);
    expect(problems[0]?.message).toMatch(/^This is not valid JSON\. ./);
  });

  it('names the field when a value is wrong, missing or unknown', () => {
    const problems = problemsOf({
      [GOAL]: { ...good[GOAL], choices_shown: 4, probe: { trials_per_item: 9, trails: 1 }, hints: true },
      [PROFILE]: { goal_ids: ['g-001'] },
    });
    expect(places(problems).sort()).toEqual([
      `${GOAL} choices_shown`,
      `${GOAL} hints`,
      `${GOAL} probe.trails`,
      `${GOAL} probe.trials_per_item`,
      `${PROFILE} student_code`,
    ]);
    expect(problems.find((p) => p.field === 'choices_shown')?.message).toBe('must be 2 or 3');
    expect(problems.every((p) => p.message.length > 0)).toBe(true);
  });

  it.each([null, [], 'text', 7])('reports %j instead of throwing', (value) => {
    expect(places(problemsOf({ [GOAL]: JSON.stringify(value) }))).toEqual([GOAL]);
  });

  it('reports problems in several files at once, including cross-file ones', () => {
    const problems = problemsOf({
      [PHRASES]: '{',
      [GOAL]: { ...good[GOAL], items: ['A', 'B', 'Q'], distractor_pool: ['A', 'B', 'C', 'Z'] },
      [PROFILE]: { ...good[PROFILE], goal_ids: ['g-001', 'g-404'] },
    });
    expect(places(problems)).toEqual([
      PHRASES,
      `${GOAL} items.2`,
      `${GOAL} distractor_pool.3`,
      `${PROFILE} goal_ids.1`,
    ]);
  });

  it('reports missing single files', () => {
    const problems = problemsOf({ [DEFAULTS]: undefined, [PHRASES]: undefined });
    expect(places(problems)).toEqual([DEFAULTS, PHRASES]);
    expect(problems[0]?.message).toBe('This file is missing.');
  });

  it('reports when there are no goals or no profiles at all', () => {
    const problems = problemsOf({ [GOAL]: undefined, [PROFILE]: undefined });
    expect(places(problems)).toEqual(['content/goals', 'content/profiles']);
    expect(parseContent({}).ok).toBe(false);
  });

  it.each([
    [SKILL, 'skill_id', 'numbers'],
    [GOAL, 'goal_id', 'g-009'],
    [PROFILE, 'student_code', 'S-009'],
  ] as const)('reports %s when %s does not match the file name', (file, field, id) => {
    expect(places(problemsOf({ [file]: { ...good[file], [field]: id } }))).toContain(`${file} ${field}`);
  });

  it('reports a goal for a skill that does not exist', () => {
    const problems = problemsOf({ [GOAL]: { ...good[GOAL], skill_id: 'shapes' } });
    expect(places(problems)).toEqual([`${GOAL} skill_id`]);
  });

  it('reports an item that is in a skill twice', () => {
    const items = [...good[SKILL].items, good[SKILL].items[1]];
    expect(places(problemsOf({ [SKILL]: { ...good[SKILL], items } }))).toEqual([`${SKILL} items.4.item_id`]);
  });

  it('reports a goal with too few letters for baseline and probe', () => {
    const goal = { ...good[GOAL], items: ['A', 'B'] };
    const twoInPlay = { ...good[PROFILE], display: { choices: 2 } };
    expect(places(problemsOf({ [GOAL]: goal, [PROFILE]: twoInPlay }))).toEqual([`${GOAL} items`]);
    expect(parse({ [GOAL]: { ...goal, choices_shown: 2 }, [PROFILE]: twoInPlay }).ok).toBe(true);
  });

  it('does not count a letter as its own wrong choice', () => {
    const goal = { ...good[GOAL], items: ['A', 'C'], distractor_pool: ['A', 'B'] };
    const twoInPlay = { ...good[PROFILE], display: { choices: 2 } };
    expect(places(problemsOf({ [GOAL]: goal, [PROFILE]: twoInPlay }))).toEqual([`${GOAL} distractor_pool`]);
  });

  it('reports a profile whose choices in play are more than its goal can fill', () => {
    const goal = { ...good[GOAL], items: ['A', 'B'], choices_shown: 2 };
    expect(places(problemsOf({ [GOAL]: goal }))).toEqual([`${PROFILE} display.choices`]);
  });

  it('reports a file in the wrong place', () => {
    expect(places(problemsOf({ 'content/goal/g-002.json': good[GOAL] }))).toEqual(['content/goal/g-002.json']);
  });

  it('checks content without eval, which a content security policy would block', () => {
    expect(z.config().jitless).toBe(true);
  });
});
