import { describe, expect, it } from 'vitest';
import { voidSession } from './machine';
import { goalStatus, openSessionIds, playProgress, summarizeSessions } from './results';
import { CONFIG, NOTHING_LIT, Runner, withPlay, World } from './testing';
import type { LogEvent, ResolvedConfig, SessionStart, SessionType } from './types';

let day = 0;

/** A session on a day of its own, later than every one before it. */
function session(
  type: SessionType,
  options: { config?: ResolvedConfig; start?: Partial<SessionStart> } = {},
): Runner {
  day += 1;
  const world = new World(new Date(Date.UTC(2026, 0, day, 15)).toISOString());
  return new Runner(type, options.config ?? CONFIG, { world, start: options.start });
}

/** A finished probe with this many of its questions right. */
function probe(right: number, options: Parameters<typeof session>[1] = {}): Runner {
  return session('probe', options).finish((index) => index < right);
}

function voided(run: Runner): LogEvent[] {
  return [...run.events, voidSession(run.events, 'helped', run.world.ctx())];
}

const logOf = (...runs: Runner[]): LogEvent[] => runs.flatMap((run) => run.events);

describe('summarizeSessions', () => {
  it('counts right first answers without a hint, out of the questions answered', () => {
    const run = session('play', { config: withPlay({ hint_1_after: null, hint_2_after: null }) });
    run.finish((index) => index >= 2);
    const [summary] = summarizeSessions(run.events);
    expect(run.trials).toHaveLength(10);
    expect(summary).toMatchObject({
      session_id: run.state.session_id,
      student_code: 'S-001',
      session_type: 'play',
      goal_id: 'g-001',
      skill_id: 'letters',
      started_at: run.events[0]?.timestamp,
      utc_offset_minutes: -420,
      questions_answered: 8,
      correct: 6,
      accuracy: 0.75,
      status: 'completed',
      void_reason: null,
      all_audio: true,
    });
  });

  it('counts only the questions reached when a session was stopped', () => {
    const run = session('probe');
    run.answer(true);
    run.send('advance');
    run.answer(false);
    run.send('end');
    expect(summarizeSessions(run.events)[0]).toMatchObject({
      questions_answered: 2, correct: 1, accuracy: 0.5, status: 'stopped',
    });
  });

  it('has no accuracy when nothing was answered', () => {
    expect(summarizeSessions(session('probe').events)[0]).toMatchObject({
      questions_answered: 0, correct: 0, accuracy: null, status: 'open', all_audio: false,
    });
  });

  it('shows voids and visual prompts', () => {
    const silent = { ...CONFIG, audio: { ...CONFIG.audio, prompts: false } };
    expect(summarizeSessions(voided(probe(8, { config: silent })))[0]).toMatchObject({
      status: 'completed', void_reason: 'helped', all_audio: false,
    });
  });

  it('lists sessions oldest first, whatever order the events are in', () => {
    const runs = [probe(8), session('play'), probe(3)];
    const summaries = summarizeSessions(logOf(...runs).reverse());
    expect(summaries.map((summary) => summary.session_id)).toEqual(runs.map((run) => run.state.session_id));
    expect(summaries.map((summary) => summary.correct)).toEqual([8, 0, 3]);
  });
});

describe('playProgress', () => {
  const who = { student_code: 'S-001', skill_id: 'letters' };
  const allCounts = (count: number) => ({ A: count, B: count, C: count, D: count });

  it('adds up play sessions until a letter lights', () => {
    const first = session('play').finish();
    expect(playProgress(first.events, who)).toEqual({ counts: allCounts(2), lit: [] });
    const second = session('play').finish();
    const both = playProgress(logOf(first, second), who);
    expect(both.counts).toEqual(allCounts(4));
    expect([...both.lit].sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('uses the light_after of each session, and never puts a letter out', () => {
    const easy = session('play', { config: withPlay({ light_after: 1 }) }).finish();
    const hard = session('play', { config: withPlay({ light_after: 10 }) }).finish();
    expect(playProgress(hard.events, who).lit).toEqual([]);
    expect(playProgress(logOf(easy, hard), who).lit).toHaveLength(4);
  });

  it('lights letters that already have enough when a session starts with a lower light_after', () => {
    const first = session('play').finish();
    const lower = session('play', { config: withPlay({ light_after: 2 }) });
    const progress = playProgress(logOf(first, lower), who);
    expect(progress.counts).toEqual(allCounts(2));
    expect([...progress.lit].sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('counts sessions that were stopped or are still open', () => {
    const open = session('play');
    open.answer(true);
    expect(Object.values(playProgress(open.events, who).counts)).toEqual([1]);
    open.send('end');
    expect(Object.values(playProgress(open.events, who).counts)).toEqual([1]);
  });

  it('leaves out voided sessions, other students, other skills, probes and the excluded session', () => {
    const other = session('play', { start: { student_code: 'S-002' } }).finish();
    const numbers = session('play', { config: { ...CONFIG, skill_id: 'numbers' } }).finish();
    const gone = voided(session('play').finish());
    const current = session('play').finish();
    const events = [...logOf(other, numbers, probe(8), current), ...gone];
    expect(playProgress(events, who).counts).toEqual(allCounts(2));
    expect(playProgress(events, { ...who, exclude_session_id: current.state.session_id })).toEqual(NOTHING_LIT);
  });

  it('shares a letter between two goals for the same skill', () => {
    const a = session('play').finish();
    const b = session('play', { config: { ...CONFIG, goal_id: 'g-002' } }).finish();
    expect(playProgress(logOf(a, b), who).counts).toEqual(allCounts(4));
  });
});

describe('goalStatus', () => {
  function status(
    events: LogEvent[],
    now: { config?: ResolvedConfig; config_version?: string; student_code?: string; goal_id?: string } = {},
  ) {
    return goalStatus(events, {
      student_code: 'S-001', goal_id: 'g-001', config: CONFIG, config_version: 'cfg-test', ...now,
    });
  }

  it('is met by three passing probes in a row', () => {
    const two = logOf(probe(8), probe(7));
    expect(status(two)).toMatchObject({ met: false, streak: 2, needed: 3, accuracy_needed: 0.8 });
    const three = [...two, ...probe(8).events];
    expect(status(three)).toMatchObject({ met: true, streak: 3 });
    expect(status([...three, ...probe(8).events])).toMatchObject({ met: true, streak: 4 });
  });

  it('starts over after a probe that did not pass, and is then no longer met', () => {
    const events = logOf(probe(8), probe(8), probe(8), probe(2));
    expect(status(events)).toMatchObject({ met: false, streak: 0 });
    expect(status([...events, ...probe(8).events])).toMatchObject({ met: false, streak: 1 });
  });

  it('is not met without probes', () => {
    expect(status([])).toEqual({ met: false, streak: 0, needed: 3, accuracy_needed: 0.8, probes: [], baselines: [] });
  });

  // The table in "Computed results".
  it.each([
    { items: 4, trials: 1, needed: 4 },
    { items: 5, trials: 1, needed: 4 },
    { items: 4, trials: 2, needed: 7 },
  ])('needs $needed right for $items letters asked $trials time(s)', ({ items, trials, needed }) => {
    const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, items);
    const config: ResolvedConfig = {
      ...CONFIG,
      items: letters,
      distractor_pool: letters,
      probe: { trials_per_item: trials, form_seed: 1 },
    };
    expect(status(probe(needed, { config }).events, { config }).streak).toBe(1);
    expect(status(probe(needed - 1, { config }).events, { config }).streak).toBe(0);
  });

  it('passes over probes that do not count, without breaking the streak', () => {
    const stopped = session('probe');
    stopped.answer(false);
    stopped.send('end');
    const silent = { ...CONFIG, audio: { ...CONFIG.audio, prompts: false } };
    const unheard = session('probe');
    unheard.answer(false, { heard: false });
    unheard.send('advance');
    unheard.finish();
    const events = [
      ...probe(8).events,
      ...voided(probe(0)),
      ...stopped.events,
      ...session('probe').events,
      ...probe(0, { config: silent }).events,
      ...unheard.events,
      ...session('baseline').finish(() => false).events,
      ...session('play').finish(() => false).events,
      ...probe(0, { start: { student_code: 'S-002' } }).events,
      ...probe(0, { config: { ...CONFIG, goal_id: 'g-002' } }).events,
      ...probe(8).events,
    ];
    expect(status(events)).toMatchObject({ streak: 2 });
    expect(status(events).probes).toHaveLength(2);
  });

  it.each<[string, ResolvedConfig]>([
    ['letters', { ...CONFIG, items: ['A', 'B', 'C'] }],
    ['order of letters', { ...CONFIG, items: ['D', 'C', 'B', 'A'] }],
    ['wrong choices', { ...CONFIG, distractor_pool: ['A', 'B', 'C', 'D', 'E'] }],
    ['number of choices', { ...CONFIG, choices_shown: 2 }],
    ['questions per letter', { ...CONFIG, probe: { ...CONFIG.probe, trials_per_item: 1 } }],
    ['form', { ...CONFIG, probe: { ...CONFIG.probe, form_seed: 2 } }],
  ])('does not count probes with different %s', (_, config) => {
    const events = probe(8, { config }).events;
    expect(status(events).probes).toHaveLength(0);
    expect(status(events, { config }).probes).toHaveLength(1);
  });

  it('still counts probes when only settings for play or display have changed', () => {
    const config = { ...withPlay({ light_after: 9 }), display: { ...CONFIG.display, choices: 2 as const } };
    expect(status(probe(8).events, { config }).probes).toHaveLength(1);
  });

  it('counts probes marked custom when the change was not to the probe itself', () => {
    const start = { config_version: 'custom-abc' };
    const sameTest = { ...withPlay({ show_letter: true }), baseline: { trials_per_item: 3 } };
    const otherTest = { ...CONFIG, probe: { ...CONFIG.probe, trials_per_item: 3 } };
    const events = logOf(probe(8, { start, config: sameTest }), probe(12, { start, config: otherTest }));
    expect(status(events).probes).toHaveLength(1);
    expect(status(events, { config: otherTest }).probes).toHaveLength(1);
  });

  it('uses the mastery values now in force', () => {
    const config = { ...CONFIG, mastery: { accuracy: 0.5, consecutive_probes: 1 } };
    expect(status(probe(4).events, { config })).toMatchObject({ met: true, needed: 1, accuracy_needed: 0.5 });
    expect(status(probe(4).events)).toMatchObject({ met: false, streak: 0 });
  });
});

describe('the sessions behind a goal', () => {
  const status = (events: readonly LogEvent[], config = CONFIG) =>
    goalStatus(events, { student_code: 'S-001', goal_id: 'g-001', config });

  it('include finished baselines of any length, which never affect whether the goal is met', () => {
    const long = { ...CONFIG, baseline: { trials_per_item: 10 } };
    const baseline = session('baseline', { config: long }).finish();
    const before = status(logOf(probe(8), probe(8)));
    const after = status(logOf(baseline, probe(8), probe(8)));
    expect(after.baselines.map(({ questions_answered }) => questions_answered)).toEqual([40]);
    expect(after).toMatchObject({ streak: before.streak, met: before.met });
  });

  it('keep a baseline that was shortened in the settings after those are reset', () => {
    const short = { ...CONFIG, baseline: { trials_per_item: 1 } };
    const baseline = session('baseline', { config: short, start: { config_version: 'custom-abc' } }).finish();
    expect(status(baseline.events).baselines).toHaveLength(1);
  });

  it('leave out baselines that were voided, stopped, not heard or about other letters', () => {
    const stopped = session('baseline');
    stopped.answer(true);
    stopped.send('end');
    const unheard = session('baseline');
    unheard.answer(true, { heard: false });
    unheard.send('advance');
    unheard.finish();
    const others = session('baseline', { config: { ...CONFIG, items: ['A', 'B', 'C'] } }).finish();
    const events = [...logOf(stopped, unheard, others), ...voided(session('baseline').finish())];
    expect(status(events).baselines).toEqual([]);
  });

  it('still count when the baseline length or the letter shown in play has changed', () => {
    const changed = { ...withPlay({ show_letter: true }), baseline: { trials_per_item: 10 } };
    const events = logOf(session('baseline').finish(), probe(8));
    expect(status(events, changed)).toMatchObject({ streak: 1 });
    expect(status(events, changed).baselines).toHaveLength(1);
  });
});

describe('active time', () => {
  const activeMs = (run: Runner) => summarizeSessions(run.events)[0]?.active_ms;

  it('adds up the time to each answer and to a pause, and leaves out the pause', () => {
    const run = session('probe');
    run.world.now += 4000;
    run.answer(true);
    run.world.now += 1500;
    run.send('advance');
    run.world.now += 2500;
    run.send('pause');
    run.world.now += 600_000;
    run.send('resume');
    run.world.now += 3000;
    run.answer(true);
    expect(activeMs(run)).toBe(4000 + 4000 + 3000);
  });

  it('leaves out the time an interrupted session waited to be continued or stopped', () => {
    const run = session('probe');
    run.world.now += 4000;
    run.answer(true);
    const days = 3 * 86_400_000;
    run.world.now += days;
    run.send('end');
    expect(activeMs(run)).toBe(4000);
    expect(activeMs(session('probe'))).toBe(0);
  });
});

describe('openSessionIds', () => {
  it('lists sessions that never ended, newest first', () => {
    const older = session('play');
    const done = probe(8);
    const newer = session('probe');
    newer.send('pause');
    expect(openSessionIds(logOf(newer, done, older))).toEqual([newer.state.session_id, older.state.session_id]);
    expect(openSessionIds(done.events)).toEqual([]);
  });
});
