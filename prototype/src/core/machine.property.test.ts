import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { restoreSession, step } from './machine';
import { playProgress } from './results';
import { logEventSchema } from './schema';
import { CONFIG, deepFreeze, Runner } from './testing';
import type { ChoiceCount, Command, PlayProgress, ResolvedConfig, SessionState, SessionType } from './types';

const hint = fc.option(fc.integer({ min: 1, max: 5 }));
const choiceCount = fc.constantFrom<ChoiceCount>(2, 3);
const configs: fc.Arbitrary<ResolvedConfig> = fc
  .record({
    items: fc.shuffledSubarray(['A', 'B', 'C', 'D', 'E'], { minLength: 3 }),
    probeChoices: choiceCount,
    playChoices: choiceCount,
    trials_per_item: fc.integer({ min: 1, max: 2 }),
    play: fc.record({
      questions_per_session: fc.integer({ min: 4, max: 8 }),
      hint_1_after: hint,
      hint_2_after: hint,
      light_after: fc.integer({ min: 1, max: 3 }),
      show_letter: fc.boolean(),
      choose_move: fc.boolean(),
    }),
    prompts: fc.boolean(),
  })
  .map(({ items, probeChoices, playChoices, trials_per_item, play, prompts }) => ({
    ...CONFIG,
    items,
    distractor_pool: items,
    choices_shown: probeChoices,
    baseline: { trials_per_item },
    probe: { trials_per_item, form_seed: 7 },
    play,
    display: { ...CONFIG.display, choices: playChoices },
    audio: { ...CONFIG.audio, prompts },
  }));

/** Mostly the commands that move a session on, with every other one mixed in at any time. */
const commands: fc.Arbitrary<Command[]> = fc.array(
  fc.oneof(
    {
      weight: 6,
      arbitrary: fc.record({ type: fc.constant('prompt_finished' as const), heard: fc.boolean() }),
    },
    {
      weight: 8,
      arbitrary: fc.record({
        type: fc.constant('select' as const),
        choiceIndex: fc.integer({ min: -1, max: 3 }),
        modality: fc.constantFrom('touch', 'mouse', 'keyboard', 'switch'),
      }),
    },
    { weight: 6, arbitrary: fc.constant<Command>({ type: 'advance' }) },
    { weight: 2, arbitrary: fc.constant<Command>({ type: 'replay_prompt' }) },
    { weight: 1, arbitrary: fc.constant<Command>({ type: 'pause' }) },
    { weight: 3, arbitrary: fc.constant<Command>({ type: 'resume' }) },
  ),
  { minLength: 20, maxLength: 150, size: 'max' },
);

const sessions = fc.record({
  type: fc.constantFrom<SessionType>('baseline', 'probe', 'play'),
  config: configs,
  seed: fc.integer({ min: 0, max: 0xffffffff }),
  prior: fc.constantFrom<PlayProgress>(
    { counts: {}, lit: [] },
    { counts: { A: 2, B: 1, C: 4 }, lit: ['C'] },
  ),
  commands,
  endsEarly: fc.boolean(),
});
type Session = typeof sessions extends fc.Arbitrary<infer T> ? T : never;

/** Runs the session, calling `after` at the start and after every command. */
function play(session: Session, after: (run: Runner) => void = () => undefined): Runner {
  const { type, config, seed, prior } = deepFreeze(session);
  const run = new Runner(type, config, { start: { seed, prior } });
  after(run);
  const script: Command[] = session.endsEarly ? [...session.commands, { type: 'end' }] : session.commands;
  for (const command of script) {
    run.world.now += 137.5;
    run.send(command);
    deepFreeze(run.state);
    after(run);
  }
  return run;
}

/**
 * Pauses and resumes, and finishes any feedback, so that a question is open
 * with its prompt playing. Returns that state without the clock, and with
 * next_seq as it was before, because only one of two compared states may need
 * the extra pause.
 */
function settle(start: SessionState, run: Runner) {
  let state = start;
  let recorded = 0;
  const send = (type: 'pause' | 'resume' | 'advance') => {
    const result = step(state, { type }, run.world.ctx());
    state = result.state;
    recorded += result.events.length;
  };
  send('pause');
  send('resume');
  if (state.phase === 'feedback') {
    send('advance');
    send('pause');
    send('resume');
  }
  return { ...state, selectable_since_ms: null, next_seq: state.next_seq - recorded };
}

/** Replays asked for since the last response are not in the log, so they are lost. */
function replaysInLog(run: Runner, questionIndex: number): number {
  const last = run.trials.at(-1);
  return last?.presentation_index === questionIndex ? last.replay_count : 0;
}

describe('any sequence of commands', () => {
  it('logs valid events with no gaps in seq', () => {
    fc.assert(
      fc.property(sessions, (session) => {
        const { events, state } = play(session);
        expect(events.map((event) => event.seq)).toEqual([...events.keys()]);
        expect(state.next_seq).toBe(events.length);
        expect(new Set(events.map((event) => event.event_id)).size).toBe(events.length);
        for (const event of events) expect(logEventSchema.safeParse(event).error).toBeUndefined();
      }),
    );
  });

  it('never says right or wrong in baseline or probe, and gives no hints there', () => {
    const measured = sessions.filter((session) => session.type !== 'play');
    fc.assert(
      fc.property(measured, (session) => {
        const { signals, trials } = play(session);
        for (const signal of signals) {
          expect(['prompt', 'response_recorded', 'session_finished']).toContain(signal.type);
          if (signal.type === 'prompt') expect(signal.level).toBe(0);
        }
        expect(trials.every((trial) => trial.prompt_level === 0)).toBe(true);
        expect(new Set(trials.map((trial) => trial.presentation_index)).size).toBe(trials.length);
      }),
    );
  });

  it('can be cut off at any moment, and restored to the same state', () => {
    let compared = 0;
    let finished = 0;
    fc.assert(
      fc.property(sessions, (session) => {
        const run = play(session, (so_far) => {
          const restored = restoreSession(so_far.events, session.prior);
          const isOver = so_far.state.phase === 'ended';
          expect(restored.paused).toBe(!isOver);
          if (isOver) {
            expect(restored).toEqual(so_far.state);
            return;
          }
          const live = settle(so_far.state, so_far);
          const expected = { ...live, replay_count: replaysInLog(so_far, live.question_index) };
          expect(settle(restored, so_far)).toEqual(live.phase === 'ended' ? live : expected);
          compared += 1;
        });
        if (run.state.end_reason === 'completed') finished += 1;
      }),
    );
    // The generated sessions must be worth comparing: many moments, and some that got to the end.
    expect(compared).toBeGreaterThan(1000);
    expect(finished).toBeGreaterThan(5);
  });

  it('works out the same play progress from the log as during the session', () => {
    const untouched = sessions.filter(({ type, prior }) => type === 'play' && prior.lit.length === 0);
    fc.assert(
      fc.property(untouched, (session) => {
        const run = play(session);
        const who = { student_code: 'S-001', skill_id: CONFIG.skill_id };
        expect(playProgress(run.events, who)).toEqual(run.state.progress);
      }),
    );
  });
});
