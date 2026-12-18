import { describe, expect, it } from 'vitest';
import { restoreSession, step, voidSession } from './machine';
import { logEventSchema } from './schema';
import { CONFIG, NOTHING_LIT, Runner, withPlay, World } from './testing';
import type { Command, ResolvedConfig, SessionState } from './types';

const EVERY_COMMAND: Command[] = [
  { type: 'prompt_finished', heard: true },
  { type: 'select', choiceIndex: 0, modality: 'touch' },
  { type: 'replay_prompt' },
  { type: 'advance' },
  { type: 'pause' },
  { type: 'resume' },
  { type: 'end' },
];

/** Which commands change anything in this state. The others must return the very same state. */
function acceptedIn(state: SessionState): string[] {
  const ctx = new World().ctx();
  return EVERY_COMMAND.filter((command) => {
    const result = step(state, command, ctx);
    if (result.state !== state) return true;
    expect(result).toEqual({ state, events: [], signals: [] });
    return false;
  }).map((command) => command.type);
}

describe('starting a session', () => {
  it('logs the start with the full configuration and asks the first question', () => {
    const run = new Runner('play');
    expect(run.events).toEqual([
      expect.objectContaining({
        event_type: 'session_started',
        seq: 0,
        schema_version: 3,
        student_code: 'S-001',
        session_type: 'play',
        goal_id: 'g-001',
        seed: 42,
        utc_offset_minutes: -420,
        config: CONFIG,
        config_version: 'cfg-test',
        app_version: '0.1.0',
        timestamp: '2026-12-16T15:00:00.000Z',
      }),
    ]);
    expect(logEventSchema.safeParse(run.events[0]).error).toBeUndefined();
    expect(run.signals).toEqual([{ type: 'prompt', itemId: run.question.item_id, level: 0 }]);
    expect(run.state).toMatchObject({ phase: 'prompting', paused: false, next_seq: 1, questions_done: 0 });
  });

  it('logs the seed that was used: form_seed in baseline and probe', () => {
    expect(new Runner('probe').events[0]).toMatchObject({ seed: CONFIG.probe.form_seed });
    expect(new Runner('baseline').state.questions).toEqual(new Runner('probe').state.questions);
  });

  it('carries earlier progress into play only', () => {
    const prior = { counts: { A: 3 }, lit: ['A'] };
    expect(new Runner('play', CONFIG, { start: { prior } }).state.progress).toEqual(prior);
    expect(new Runner('probe', CONFIG, { start: { prior } }).state.progress).toEqual(NOTHING_LIT);
  });
});

describe('which commands are accepted', () => {
  it('follows the state diagram', () => {
    const run = new Runner('play');
    expect(acceptedIn(run.state)).toEqual(['prompt_finished', 'pause', 'end']);
    run.send('prompt_finished');
    expect(acceptedIn(run.state)).toEqual(['select', 'replay_prompt', 'pause', 'end']);
    run.answer(false);
    expect(acceptedIn(run.state)).toEqual(['advance', 'pause', 'end']);
    run.send('end');
    expect(acceptedIn(run.state)).toEqual([]);
  });

  it.each(['prompting', 'awaiting', 'feedback'])('accepts only resume and end while paused in %s', (phase) => {
    const run = new Runner('play');
    if (phase === 'awaiting') run.send('prompt_finished');
    if (phase === 'feedback') run.answer(true);
    run.send('pause');
    expect(run.state).toMatchObject({ phase, paused: true });
    expect(acceptedIn(run.state)).toEqual(['resume', 'end']);
  });

  it('absorbs a double tap', () => {
    const run = new Runner('play');
    run.answer(true);
    const again = run.send('select');
    expect(again.events).toEqual([]);
    expect(run.trials).toHaveLength(1);
  });

  it.each([-1, 3, 0.5, Number.NaN])('ignores choice %s, which does not exist', (choiceIndex) => {
    const run = new Runner('play');
    run.send('prompt_finished');
    const before = run.state;
    const result = run.send({ type: 'select', choiceIndex, modality: 'touch' });
    expect(result.state).toBe(before);
    expect(result.events).toEqual([]);
  });
});

describe('a response', () => {
  it('is logged with everything about the question and the answer', () => {
    const run = new Runner('play');
    const { item_id, choices, correct_position } = run.question;
    run.send('prompt_finished');
    run.world.now += 1234.6;
    run.send({ type: 'select', choiceIndex: correct_position, modality: 'switch' });
    expect(run.lastTrial).toMatchObject({
      event_type: 'trial',
      seq: 1,
      skill_id: 'letters',
      item_id,
      presentation_index: 0,
      choices_shown: choices,
      response: item_id,
      correct: true,
      correct_position,
      prompt_level: 0,
      retry_count: 0,
      replay_count: 0,
      response_ms: 1235,
      prompt_modality: 'audio',
      input_modality: 'switch',
    });
    expect(logEventSchema.safeParse(run.lastTrial).error).toBeUndefined();
  });

  it('records which wrong choice was picked', () => {
    const run = new Runner('play');
    run.answer(false);
    expect(run.lastTrial.correct).toBe(false);
    expect(run.lastTrial.response).not.toBe(run.lastTrial.item_id);
    expect(run.state.last_response?.correct).toBe(false);
    expect(run.question.choices[run.state.last_response?.choice_index ?? -1]).toBe(run.lastTrial.response);
  });

  it('is marked visual when prompt audio is off', () => {
    const run = new Runner('probe', { ...CONFIG, audio: { ...CONFIG.audio, prompts: false } });
    run.answer(true);
    expect(run.lastTrial.prompt_modality).toBe('visual');
  });

  it('is marked "both" in play when the letter was shown and heard', () => {
    const config = withPlay({ show_letter: true });
    const run = new Runner('play', config);
    run.answer(true);
    run.send('advance');
    run.answer(true, { heard: false });
    expect(run.trials.map((trial) => trial.prompt_modality)).toEqual(['both', 'visual']);
    expect(logEventSchema.safeParse(run.trials[0]).error).toBeUndefined();

    for (const type of ['baseline', 'probe'] as const) {
      const test = new Runner(type, config);
      test.answer(true);
      expect(test.lastTrial.prompt_modality).toBe('audio');
    }
  });

  describe('to a prompt that could not be played', () => {
    const modalities = (run: Runner) => run.trials.map((trial) => trial.prompt_modality);

    it('is marked "none", and the next question starts afresh', () => {
      const run = new Runner('probe');
      run.answer(true, { heard: false });
      run.send('advance');
      run.answer(true);
      expect(modalities(run)).toEqual(['none', 'audio']);
      expect(logEventSchema.safeParse(run.trials[0]).error).toBeUndefined();
    });

    it('is marked audio once a replay is heard, even if a later one is not', () => {
      const run = new Runner('probe');
      for (const heard of [false, true, false]) {
        run.send({ type: 'prompt_finished', heard });
        if (run.state.replay_count < 2) run.send('replay_prompt');
      }
      run.answer(true);
      expect(modalities(run)).toEqual(['audio']);
    });

    it('stays "none" on a retry that has no prompt of its own', () => {
      const run = new Runner('play', withPlay({ hint_1_after: null, hint_2_after: null }));
      run.answer(false, { heard: false });
      run.send('advance');
      run.answer(true);
      expect(modalities(run)).toEqual(['none', 'none']);
    });

    it('is judged by the prompt that follows a pause', () => {
      const run = new Runner('probe');
      run.send('prompt_finished');
      run.send('pause');
      run.send('resume');
      run.answer(true, { heard: false });
      expect(modalities(run)).toEqual(['none']);
    });
  });

  it('is never timed below zero', () => {
    const run = new Runner('play');
    run.send('prompt_finished');
    run.world.now -= 50;
    run.answer(true);
    expect(run.lastTrial.response_ms).toBe(0);
  });

  it('is timed from when choices were last selectable, leaving out pauses and replays', () => {
    const run = new Runner('play');
    run.send('prompt_finished');
    run.world.now += 5000;
    run.send('pause');
    run.world.now += 60_000;
    run.send('resume');
    run.world.now += 2000;
    run.send('prompt_finished');
    run.world.now += 400;
    run.send('replay_prompt');
    run.world.now += 2000;
    run.send('prompt_finished');
    run.world.now += 700;
    run.answer(true);
    expect(run.lastTrial.response_ms).toBe(700);
  });
});

describe('baseline and probe', () => {
  it.each(['baseline', 'probe'] as const)('%s takes one response per question and gives no hints', (type) => {
    const run = new Runner(type).finish(() => false);
    expect(run.trials.map((trial) => trial.presentation_index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(run.trials.every((trial) => trial.prompt_level === 0 && trial.retry_count === 0)).toBe(true);
    expect(run.state.end_reason).toBe('completed');
  });

  it.each(['baseline', 'probe'] as const)('%s signals the same thing for right and wrong', (type) => {
    const right = new Runner(type).finish(() => true);
    const wrong = new Runner(type).finish(() => false);
    expect(wrong.signals).toEqual(right.signals);
    expect(new Set(right.signals.map((signal) => signal.type))).toEqual(
      new Set(['prompt', 'response_recorded', 'session_finished']),
    );
  });

  it('never adds to play progress', () => {
    expect(new Runner('probe', withPlay({ light_after: 1 })).finish().state.progress).toEqual(NOTHING_LIT);
  });

  it('allows a replay, and counts it', () => {
    const run = new Runner('probe');
    run.send('prompt_finished');
    run.send('replay_prompt');
    run.answer(true);
    expect(run.lastTrial).toMatchObject({ replay_count: 1, prompt_level: 0 });
  });
});

describe('play: retries and hints', () => {
  /** Answers one question wrongly n times, and returns the prompt level of each response. */
  function levels(play: Partial<ResolvedConfig['play']>, wrong: number): number[] {
    const run = new Runner('play', withPlay(play));
    for (let i = 0; i < wrong; i += 1) {
      run.answer(false);
      run.send('advance');
    }
    run.answer(true);
    expect(run.trials.map((trial) => trial.retry_count)).toEqual([...Array(wrong + 1).keys()]);
    return run.trials.map((trial) => trial.prompt_level);
  }

  it('follows the hint ladder', () => {
    expect(levels({}, 3)).toEqual([0, 1, 2, 2]);
    expect(levels({ hint_1_after: 2, hint_2_after: 4 }, 5)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('can have either hint off, or both', () => {
    expect(levels({ hint_1_after: null }, 3)).toEqual([0, 0, 2, 2]);
    expect(levels({ hint_2_after: null }, 3)).toEqual([0, 1, 1, 1]);
    expect(levels({ hint_1_after: null, hint_2_after: null }, 3)).toEqual([0, 0, 0, 0]);
  });

  it('goes straight to the highlight if that comes first or at the same time', () => {
    expect(levels({ hint_1_after: 3, hint_2_after: 1 }, 3)).toEqual([0, 2, 2, 2]);
    expect(levels({ hint_1_after: 2, hint_2_after: 2 }, 2)).toEqual([0, 0, 2]);
  });

  it('asks the same question again with the same choices', () => {
    const run = new Runner('play');
    const before = run.question;
    run.answer(false);
    run.send('advance');
    expect(run.question).toBe(before);
    expect(run.state).toMatchObject({ question_index: 0, wrong_count: 1, questions_done: 0, last_response: null });
  });

  it('repeats the prompt at a hint level, and says which level', () => {
    const run = new Runner('play');
    run.answer(false);
    expect(run.state.prompt_level).toBe(0);
    const { state, signals } = run.send('advance');
    expect(state).toMatchObject({ phase: 'prompting', prompt_level: 1 });
    expect(signals).toEqual([{ type: 'prompt', itemId: run.question.item_id, level: 1 }]);
  });

  it('goes back to the choices without a prompt below the first hint, and times that afresh', () => {
    const run = new Runner('play', withPlay({ hint_1_after: 2, hint_2_after: 3 }));
    run.answer(false);
    run.world.now += 1500;
    const { state, signals, events } = run.send('advance');
    expect(state).toMatchObject({ phase: 'awaiting', prompt_level: 0, selectable_since_ms: run.world.now });
    expect([signals, events]).toEqual([[], []]);
    run.world.now += 300;
    run.answer(true);
    expect(run.lastTrial.response_ms).toBe(300);
  });

  it('starts the next question without hints or counts', () => {
    const run = new Runner('play');
    run.send('prompt_finished');
    run.send('replay_prompt');
    run.answer(false);
    run.send('advance');
    run.answer(true);
    const { signals } = run.send('advance');
    expect(run.state).toMatchObject({
      phase: 'prompting', question_index: 1, questions_done: 1, wrong_count: 0, replay_count: 0, prompt_level: 0,
    });
    expect(signals).toEqual([{ type: 'prompt', itemId: run.question.item_id, level: 0 }]);
  });

  it('signals right and wrong', () => {
    const run = new Runner('play');
    const itemId = run.question.item_id;
    expect(run.answer(false).signals).toEqual([{ type: 'incorrect', itemId }]);
    run.send('advance');
    expect(run.answer(true).signals).toEqual([{ type: 'correct', itemId }]);
  });

  it('counts replays over the whole question, and repeats the prompt at the current level', () => {
    const run = new Runner('play');
    run.send('prompt_finished');
    run.send('replay_prompt');
    run.answer(false);
    run.send('advance');
    run.send('prompt_finished');
    const { signals, events } = run.send('replay_prompt');
    expect(signals).toEqual([{ type: 'prompt', itemId: run.question.item_id, level: 1 }]);
    expect(events).toEqual([]);
    run.answer(true);
    expect(run.trials.map((trial) => trial.replay_count)).toEqual([1, 2]);
  });
});

describe('play: lighting a letter', () => {
  const twoLetters: ResolvedConfig = {
    ...withPlay({ light_after: 2 }),
    items: ['A', 'B'],
    distractor_pool: ['A', 'B'],
    display: { ...CONFIG.display, choices: 2 },
  };

  it('happens once, with the answer that reaches light_after', () => {
    const run = new Runner('play', twoLetters).finish();
    const lit = run.signals.filter((signal) => signal.type === 'item_lit').map((signal) => signal.itemId);
    expect([...lit].sort()).toEqual(['A', 'B']);
    expect(run.state.progress.counts).toEqual({ A: 4, B: 4 });
    const at = run.signals.findIndex((signal) => signal.type === 'item_lit');
    const correctBefore = run.signals
      .slice(0, at)
      .filter((signal) => signal.type === 'correct' && signal.itemId === lit[0]);
    expect(correctBefore).toHaveLength(2);
    expect(run.signals[at - 1]).toEqual({ type: 'correct', itemId: lit[0] });
  });

  it('does not count answers after a wrong one, hinted or not', () => {
    for (const hint_1_after of [1, null]) {
      const config = { ...twoLetters, play: { ...twoLetters.play, hint_1_after, hint_2_after: null } };
      expect(new Runner('play', config).finish(() => false).state.progress).toEqual(NOTHING_LIT);
    }
  });

  it('lights a letter that already has enough answers when the session starts', () => {
    const start = { prior: { counts: { A: 2, B: 1 }, lit: [] } };
    const run = new Runner('play', twoLetters, { start });
    expect(run.state.progress.lit).toEqual(['A']);
    expect(restoreSession(run.events, start.prior).progress).toEqual(run.state.progress);
  });

  it('carries on from earlier sessions, and never lights a letter twice', () => {
    const start = { prior: { counts: { A: 1, B: 9 }, lit: ['B'] } };
    const run = new Runner('play', twoLetters, { start }).finish();
    expect(run.signals.filter((signal) => signal.type === 'item_lit')).toEqual([{ type: 'item_lit', itemId: 'A' }]);
    expect(run.state.progress).toEqual({ counts: { A: 5, B: 13 }, lit: ['B', 'A'] });
    expect(start.prior).toEqual({ counts: { A: 1, B: 9 }, lit: ['B'] });
  });
});

describe('pausing', () => {
  it('logs both ends and repeats the prompt at the current level', () => {
    const run = new Runner('play');
    run.answer(false);
    run.send('advance');
    run.send('prompt_finished');
    expect(run.send('pause').events[0]).toMatchObject({ event_type: 'session_paused', seq: 2 });
    const { state, events, signals } = run.send('resume');
    expect(events).toEqual([expect.objectContaining({ event_type: 'session_resumed', seq: 3 })]);
    expect(state).toMatchObject({ phase: 'prompting', paused: false, selectable_since_ms: null });
    expect(signals).toEqual([{ type: 'prompt', itemId: run.question.item_id, level: 1 }]);
  });

  it('does not count the repeated prompt as a replay', () => {
    const run = new Runner('probe');
    run.send('pause');
    run.send('resume');
    run.answer(true);
    expect(run.lastTrial.replay_count).toBe(0);
  });

  it('stays in feedback when resumed there, so that advance moves on', () => {
    const run = new Runner('play');
    run.answer(true);
    run.send('pause');
    expect(run.send('resume')).toMatchObject({ signals: [], state: { phase: 'feedback' } });
    run.send('advance');
    expect(run.state).toMatchObject({ phase: 'prompting', question_index: 1 });
  });
});

describe('ending', () => {
  it('completes after the last feedback', () => {
    const run = new Runner('play');
    while (run.state.questions_done < 8) {
      run.send('advance');
      run.answer(true);
    }
    expect(run.state.phase).toBe('feedback');
    const { state, events, signals } = run.send('advance');
    expect(state).toMatchObject({ phase: 'ended', end_reason: 'completed', questions_done: 8 });
    expect(events).toEqual([expect.objectContaining({ event_type: 'session_ended', reason: 'completed' })]);
    expect(signals).toEqual([{ type: 'session_finished', sessionType: 'play' }]);
  });

  it('counts as completed while the last feedback still shows, even when paused', () => {
    const run = new Runner('probe');
    while (run.state.questions_done < 8) {
      run.send('advance');
      run.answer(false);
    }
    run.send('pause');
    expect(run.send('end').events[0]).toMatchObject({ reason: 'completed' });
  });

  it('counts as stopped while the last question still needs a right answer', () => {
    const run = new Runner('play');
    while (run.state.question_index < 7) {
      run.answer(true);
      run.send('advance');
    }
    run.answer(false);
    expect(run.send('end').events[0]).toMatchObject({ reason: 'stopped' });
  });

  it.each(['prompting', 'awaiting', 'feedback', 'paused'])('can stop early from %s', (from) => {
    const run = new Runner('probe');
    if (from === 'awaiting') run.send('prompt_finished');
    if (from === 'feedback') run.answer(true);
    if (from === 'paused') run.send('pause');
    const { state, signals } = run.send('end');
    expect(state).toMatchObject({ phase: 'ended', paused: false, end_reason: 'stopped' });
    expect(signals).toEqual([{ type: 'session_finished', sessionType: 'probe' }]);
  });
});

describe('restoreSession', () => {
  it('restores into feedback, paused, when the last event is a response', () => {
    const run = new Runner('play');
    run.send('prompt_finished');
    run.send('replay_prompt');
    run.answer(false);
    const restored = restoreSession(run.events, NOTHING_LIT);
    expect(restored).toEqual({ ...run.state, paused: true });
    expect(restored).toMatchObject({ phase: 'feedback', wrong_count: 1, replay_count: 1, next_seq: 2 });
  });

  it('restores an open question with its hint level and counts', () => {
    const run = new Runner('play');
    for (const correct of [true, false, false]) {
      run.answer(correct);
      run.send('advance');
    }
    run.send('pause');
    const restored = restoreSession(run.events, NOTHING_LIT);
    expect(restored).toEqual(run.state);
    expect(restored).toMatchObject({ phase: 'prompting', question_index: 1, wrong_count: 2, prompt_level: 2 });
  });

  it('restores a session in which nothing was answered', () => {
    const run = new Runner('probe');
    expect(restoreSession(run.events, NOTHING_LIT)).toEqual({ ...run.state, paused: true });
  });

  it('keeps the last response in feedback when nothing is left to ask', () => {
    const run = new Runner('probe');
    while (run.state.questions_done < 8) {
      run.send('advance');
      run.answer(true);
    }
    run.send('pause');
    const restored = restoreSession(run.events, NOTHING_LIT);
    expect(restored).toEqual(run.state);
    expect(step(restored, { type: 'end' }, run.world.ctx()).events[0]).toMatchObject({ reason: 'completed' });
  });

  it('accepts events in any order and leaves them alone', () => {
    const run = new Runner('play');
    run.answer(false);
    run.send('advance');
    run.answer(true);
    const shuffled = Object.freeze([...run.events].reverse());
    expect(restoreSession(shuffled, NOTHING_LIT)).toEqual(restoreSession(run.events, NOTHING_LIT));
  });

  it('adds the progress of this session to the earlier progress', () => {
    const prior = { counts: { A: 2, B: 2, C: 2, D: 2 }, lit: [] };
    const run = new Runner('play', CONFIG, { start: { prior } });
    const { item_id } = run.question;
    run.answer(true);
    expect(restoreSession(run.events, prior).progress).toEqual({
      counts: { ...prior.counts, [item_id]: 3 },
      lit: [item_id],
    });
  });

  it('returns the ended state of a session that has ended', () => {
    const completed = new Runner('play').finish((index) => index % 2 === 0);
    expect(restoreSession(completed.events, NOTHING_LIT)).toEqual(completed.state);
    const stopped = new Runner('play');
    stopped.answer(false);
    stopped.send('end');
    expect(restoreSession(stopped.events, NOTHING_LIT)).toEqual(stopped.state);
  });

  it('says what is wrong when the start is missing', () => {
    const run = new Runner('play');
    run.answer(true);
    expect(() => restoreSession(run.events.slice(1), NOTHING_LIT)).toThrow('session_started');
    expect(() => restoreSession([], NOTHING_LIT)).toThrow('session_started');
  });
});

describe('voidSession', () => {
  it('adds an event that belongs to the session and follows its last one', () => {
    const run = new Runner('probe').finish();
    const ctx = { ...run.world.ctx(), appVersion: '0.2.0' };
    const event = voidSession([...run.events].reverse(), 'helped', ctx);
    expect(event).toMatchObject({
      event_type: 'session_voided',
      reason: 'helped',
      student_code: 'S-001',
      session_id: run.state.session_id,
      session_type: 'probe',
      config_version: 'cfg-test',
      app_version: '0.2.0',
      seq: run.events.length,
    });
    expect(logEventSchema.safeParse(event).error).toBeUndefined();
  });

  it('refuses an open session and a second void', () => {
    const run = new Runner('probe');
    expect(() => voidSession(run.events, 'other', run.world.ctx())).toThrow('still open');
    run.send('end');
    const voided = voidSession(run.events, 'other', run.world.ctx());
    expect(() => voidSession([...run.events, voided], 'other', run.world.ctx())).toThrow('already voided');
  });
});
