import { beforeEach, describe, expect, it, vi } from 'vitest';
import { summarizeSessions, type ResolvedConfig, type SessionType } from '@/core';
import { continueController, startController } from './controller';
import type { SessionController } from './controller';
import { fakeDeps, FakeSpeech, noProgress, phrases, testConfig, testStart } from './fakes';
import type { FakeDeps } from './fakes';

const PAUSE_MS = 1500;

beforeEach(() => {
  vi.useFakeTimers();
  return () => vi.useRealTimers();
});

/** Lets promises settle without any time passing. */
const settle = () => vi.advanceTimersByTimeAsync(0);

function setUp(type: SessionType = 'play', changes: Partial<ResolvedConfig> = {}, deps: FakeDeps = fakeDeps()) {
  const controller = startController(deps, { config: testConfig(changes), start: testStart(type) });
  return { controller, ...deps };
}

type Session = ReturnType<typeof setUp>;

const stateOf = (controller: SessionController) => controller.getSnapshot().state;

function question(controller: SessionController) {
  const state = stateOf(controller);
  const current = state.questions[state.question_index];
  if (!current) throw new Error('No question');
  return current;
}

/** Whatever is being said reaches its end. */
async function finishSpeech({ speech }: Session) {
  speech.finish();
  await settle();
}

function answer({ controller }: Session, kind: 'right' | 'wrong' = 'right') {
  const { correct_position, choices } = question(controller);
  controller.choose(kind === 'right' ? correct_position : (correct_position + 1) % choices.length, 'touch');
}

/** From a prompt to the next prompt, or to the end. */
async function answerAndMoveOn(session: Session) {
  await finishSpeech(session);
  answer(session);
  session.speech.finish();
  await vi.advanceTimersByTimeAsync(PAUSE_MS);
}

/** Saving works up to the moment the session resumes, and then waits. */
function holdOnceResumed({ controller, writer }: Session): () => void {
  let release = () => {};
  const stop = controller.subscribe(() => {
    if (stateOf(controller).paused) return;
    stop();
    release = writer.hold();
  });
  return () => release();
}

const seqs = (session: Session) => session.writer.saved.map((event) => event.seq);
const unsavedTypes = ({ controller }: Session) => controller.getSnapshot().unsaved.map((event) => event.event_type);

describe('prompts', () => {
  it('speaks the prompt at the set volume, and opens the choices when it ends', async () => {
    const session = setUp();
    const { controller, speech } = session;
    expect(speech.said).toEqual([{ text: `Tap the letter ${question(controller).item_id}.`, volume: 0.5 }]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stateOf(controller).phase).toBe('prompting');

    await finishSpeech(session);
    expect(stateOf(controller).phase).toBe('awaiting');
    expect(controller.getSnapshot().speechFailed).toBe(false);
  });

  it('opens the choices when speech fails, and says so until a prompt works', async () => {
    const { controller, speech } = setUp();
    speech.finish('failed');
    await settle();
    expect(stateOf(controller).phase).toBe('awaiting');
    expect(controller.getSnapshot().speechFailed).toBe(true);

    controller.replay();
    expect(controller.getSnapshot().speechFailed).toBe(true);
    speech.finish();
    await settle();
    expect(controller.getSnapshot().speechFailed).toBe(false);
  });

  it('logs whether the prompt behind each answer was heard', async () => {
    const session = setUp('probe');
    const { controller, speech, writer } = session;
    speech.finish('failed');
    await settle();
    answer(session);
    speech.finish();
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    speech.finish('failed');
    await settle();
    controller.replay();
    await finishSpeech(session);
    answer(session);
    await settle();
    expect(writer.saved.filter((event) => event.event_type === 'trial').map((trial) => trial.prompt_modality))
      .toEqual(['none', 'audio']);
  });

  it('does not leave the student stuck when something else cuts the prompt off', async () => {
    const { controller, speech } = setUp();
    speech.finish('stopped');
    await settle();
    expect(stateOf(controller).phase).toBe('awaiting');
    expect(controller.getSnapshot().speechFailed).toBe(true);
  });

  it('opens the choices by itself when prompt audio is off, after the first snapshot', async () => {
    const { controller, speech } = setUp('play', { audio: { prompts: false, feedback: true, volume: 1 } });
    expect(stateOf(controller).phase).toBe('prompting');
    await settle();
    expect(stateOf(controller).phase).toBe('awaiting');
    expect(speech.said).toEqual([]);
  });

  it('repeats the prompt on request, once, and waits for the repeat', async () => {
    const session = setUp();
    const { controller, speech } = session;
    await finishSpeech(session);
    controller.replay();
    controller.replay();
    await settle();
    expect(speech.said).toHaveLength(2);
    expect(stateOf(controller)).toMatchObject({ phase: 'prompting', replay_count: 1 });
    await finishSpeech(session);
    expect(stateOf(controller).phase).toBe('awaiting');
  });
});

describe('the snapshot', () => {
  it('is the same object until something changes', async () => {
    const session = setUp();
    await settle();
    const before = session.controller.getSnapshot();
    session.controller.next();
    session.controller.choose(0, 'touch');
    await settle();
    expect(session.controller.getSnapshot()).toBe(before);
    await finishSpeech(session);
    expect(session.controller.getSnapshot()).not.toBe(before);
  });

  it('gives each signal a higher id', async () => {
    const session = setUp();
    const first = session.controller.getSnapshot().lastSignal;
    expect(first?.signal.type).toBe('prompt');
    await finishSpeech(session);
    answer(session);
    const second = session.controller.getSnapshot().lastSignal;
    expect(second?.signal.type).toBe('correct');
    expect(second?.id).toBeGreaterThan(first?.id ?? Infinity);
  });

  it('shows feedback at once, before the answer is saved', async () => {
    const session = setUp();
    await finishSpeech(session);
    const seen: string[] = [];
    session.controller.subscribe(() => seen.push(stateOf(session.controller).phase));
    session.writer.hold();
    answer(session);
    expect(seen).toEqual(['feedback']);
  });

  it('stops telling a listener that has left', async () => {
    const session = setUp();
    await settle();
    const listener = vi.fn();
    session.controller.subscribe(listener)();
    await finishSpeech(session);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('feedback', () => {
  it.each([
    ['play', 'right', phrases.correct],
    ['play', 'wrong', phrases.try_again],
    ['probe', 'right', phrases.neutral],
    ['probe', 'wrong', phrases.neutral],
    ['baseline', 'right', phrases.neutral],
    ['baseline', 'wrong', phrases.neutral],
  ] as const)('in %s, after a %s answer, says "%s"', async (type, kind, phrase) => {
    const session = setUp(type);
    await finishSpeech(session);
    answer(session, kind);
    expect(session.speech.texts.slice(1)).toEqual([phrase]);
  });

  it('is silent when feedback audio is off, and still moves on', async () => {
    const session = setUp('play', { audio: { prompts: true, feedback: false, volume: 1 } });
    await finishSpeech(session);
    answer(session);
    expect(session.speech.said).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(stateOf(session.controller).question_index).toBe(1);
  });

  it('logs one answer for a double tap', async () => {
    const session = setUp();
    await finishSpeech(session);
    answer(session);
    answer(session, 'wrong');
    await settle();
    expect(session.writer.savedTypes).toEqual(['session_started', 'trial']);
    expect(session.speech.texts.slice(1)).toEqual([phrases.correct]);
  });
});

describe('moving on by itself', () => {
  type Condition = 'time' | 'phrase' | 'save';

  it.each<[Condition, Condition[]]>([
    ['time', ['phrase', 'save']],
    ['phrase', ['time', 'save']],
    ['save', ['time', 'phrase']],
  ])('waits for the %s when it is the slowest', async (slowest, others) => {
    const session = setUp();
    await finishSpeech(session);
    const release = session.writer.hold();
    answer(session);
    const meet: Record<Condition, () => Promise<unknown>> = {
      time: () => vi.advanceTimersByTimeAsync(PAUSE_MS),
      phrase: () => finishSpeech(session),
      save: () => {
        release();
        return settle();
      },
    };
    for (const condition of others) await meet[condition]();
    expect(stateOf(session.controller).phase).toBe('feedback');
    await meet[slowest]();
    expect(stateOf(session.controller)).toMatchObject({ phase: 'prompting', question_index: 1 });
  });

  it('waits for the whole pause', async () => {
    const session = setUp();
    await finishSpeech(session);
    answer(session);
    session.speech.finish();
    await vi.advanceTimersByTimeAsync(PAUSE_MS - 1);
    expect(stateOf(session.controller).phase).toBe('feedback');
    await vi.advanceTimersByTimeAsync(1);
    expect(stateOf(session.controller).phase).toBe('prompting');
  });

  it('moves on when the phrase cannot be spoken', async () => {
    const session = setUp();
    await finishSpeech(session);
    answer(session);
    session.speech.finish('failed');
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(stateOf(session.controller).question_index).toBe(1);
    expect(session.controller.getSnapshot().speechFailed).toBe(false);
  });

  it('ignores next()', async () => {
    const session = setUp();
    await finishSpeech(session);
    answer(session);
    await settle();
    session.controller.next();
    expect(stateOf(session.controller).phase).toBe('feedback');
    expect(session.controller.getSnapshot().waitingForNext).toBe(false);
  });
});

describe('moving on by tap', () => {
  const tap: Partial<ResolvedConfig> = { feedback: { advance: 'tap', pause_ms: PAUSE_MS } };

  it('offers Next only once the answer is saved, and never moves on alone', async () => {
    const session = setUp('play', tap);
    await finishSpeech(session);
    const release = session.writer.hold();
    answer(session);
    await settle();
    expect(session.controller.getSnapshot().waitingForNext).toBe(false);
    session.controller.next();
    expect(stateOf(session.controller).phase).toBe('feedback');

    release();
    await settle();
    expect(session.controller.getSnapshot().waitingForNext).toBe(true);
    session.speech.finish();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stateOf(session.controller).phase).toBe('feedback');
  });

  it('cuts the phrase off and moves on', async () => {
    const session = setUp('play', tap);
    await finishSpeech(session);
    answer(session);
    await settle();
    expect(session.speech.speaking).toBe(true);
    session.controller.next();
    await settle();
    expect(stateOf(session.controller)).toMatchObject({ phase: 'prompting', question_index: 1 });
    expect(session.controller.getSnapshot().waitingForNext).toBe(false);
  });

  it('does not offer Next for an answer that is saved after a pause', async () => {
    const session = setUp('play', tap);
    await finishSpeech(session);
    const release = session.writer.hold();
    answer(session);
    session.controller.pause();
    release();
    await settle();
    expect(session.controller.getSnapshot().waitingForNext).toBe(false);
  });
});

describe('choosing a move', () => {
  /** In the gnome village four questions make two moves, after the second and the last. */
  const choosing = (changes: Partial<ResolvedConfig> = {}): Partial<ResolvedConfig> =>
    ({ play: { ...testConfig().play, choose_move: true }, ...changes });
  const turnOf = ({ controller }: Session) => controller.getSnapshot().turn;
  const MOVE_MS = 1800;

  /** Up to the moment the first moves open. */
  async function untilMoves(changes: Partial<ResolvedConfig> = {}) {
    const session = setUp('play', choosing(changes));
    await answerAndMoveOn(session);
    await answerAndMoveOn(session);
    return session;
  }

  it('comes after the answer is acknowledged, and waits for as long as it takes', async () => {
    const session = setUp('play', choosing());
    await answerAndMoveOn(session);
    expect(turnOf(session)).toBeNull();
    await finishSpeech(session);
    answer(session);
    expect(turnOf(session)).toEqual({ openSince: null, made: null });
    session.controller.chooseMove('wind');
    expect(turnOf(session)).toEqual({ openSince: null, made: null });

    session.speech.finish();
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(turnOf(session)).toEqual({ openSince: expect.any(Number), made: null });
    expect(session.speech.texts.at(-1)).toBe(phrases.choose_move);
    session.speech.finish();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(stateOf(session.controller)).toMatchObject({ phase: 'feedback', question_index: 1 });
  });

  it('plays the move out, once, and then asks the next question', async () => {
    const session = await untilMoves();
    session.controller.chooseMove('wind');
    expect(session.speech.speaking).toBe(false);
    expect(turnOf(session)).toEqual({ openSince: null, made: 'wind' });
    await vi.advanceTimersByTimeAsync(MOVE_MS - 1);
    session.controller.chooseMove('light');
    expect(turnOf(session)?.made).toBe('wind');
    expect(stateOf(session.controller).phase).toBe('feedback');
    await vi.advanceTimersByTimeAsync(1);
    expect(stateOf(session.controller)).toMatchObject({ phase: 'prompting', question_index: 2 });
    expect(turnOf(session)).toBeNull();
  });

  it('logs nothing, and leaves the response time alone', async () => {
    const session = await untilMoves();
    const before = session.writer.savedTypes;
    await vi.advanceTimersByTimeAsync(30_000);
    session.controller.chooseMove('wind');
    await vi.advanceTimersByTimeAsync(MOVE_MS);
    expect(session.writer.savedTypes).toEqual(before);
    await finishSpeech(session);
    await vi.advanceTimersByTimeAsync(700);
    answer(session);
    await settle();
    expect(session.writer.saved.at(-1)).toMatchObject({ event_type: 'trial', response_ms: 700 });
  });

  it('comes before the end too', async () => {
    const session = await untilMoves();
    session.controller.chooseMove('wind');
    await vi.advanceTimersByTimeAsync(MOVE_MS);
    await answerAndMoveOn(session);
    await answerAndMoveOn(session);
    expect(turnOf(session)).toEqual({ openSince: expect.any(Number), made: null });
    session.controller.chooseMove('stars');
    await vi.advanceTimersByTimeAsync(MOVE_MS);
    expect(stateOf(session.controller)).toMatchObject({ phase: 'ended', end_reason: 'completed' });
  });

  it('stands in for Next', async () => {
    const tap = choosing({ feedback: { advance: 'tap', pause_ms: PAUSE_MS } });
    const session = setUp('play', tap);
    await finishSpeech(session);
    answer(session);
    await settle();
    session.controller.next();
    await finishSpeech(session);
    answer(session);
    await settle();
    expect(session.controller.getSnapshot().waitingForNext).toBe(false);
    session.speech.finish();
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(session.controller.getSnapshot().waitingForNext).toBe(false);
    session.controller.chooseMove('light');
    await vi.advanceTimersByTimeAsync(MOVE_MS);
    expect(stateOf(session.controller)).toMatchObject({ phase: 'prompting', question_index: 2 });
  });

  it('is offered again after a pause, but not once it is made', async () => {
    const session = await untilMoves();
    session.controller.pause();
    session.controller.chooseMove('wind');
    expect(turnOf(session)).toEqual({ openSince: null, made: null });
    session.controller.resume();
    await settle();
    expect(turnOf(session)).toEqual({ openSince: expect.any(Number), made: null });

    session.controller.chooseMove('wind');
    session.controller.pause();
    await vi.advanceTimersByTimeAsync(MOVE_MS);
    expect(stateOf(session.controller)).toMatchObject({ paused: true, phase: 'feedback' });
    session.controller.resume();
    await settle();
    expect(stateOf(session.controller)).toMatchObject({ phase: 'prompting', question_index: 2 });
  });

  it('is offered again when the app was closed before it was made', async () => {
    const first = await untilMoves();
    first.controller.dispose();
    const controller = continueController(fakeDeps(), { events: first.writer.saved, prior: noProgress });
    await settle();
    expect(controller.getSnapshot().turn).toEqual({ openSince: expect.any(Number), made: null });
  });

  it('does not go on after dispose', async () => {
    const session = await untilMoves();
    session.controller.chooseMove('wind');
    session.controller.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(stateOf(session.controller).phase).toBe('feedback');
  });

  it.each<[string, SessionType, Partial<ResolvedConfig>]>([
    ['with the setting off', 'play', {}],
    ['in the plain game', 'play', choosing({ game: 'plain' })],
    ['in a probe', 'probe', choosing()],
    ['in a baseline', 'baseline', choosing()],
  ])('never happens %s', async (_name, type, changes) => {
    const session = setUp(type, changes);
    const turns = new Set<unknown>();
    session.controller.subscribe(() => turns.add(turnOf(session)));
    for (let i = 0; i < 4; i += 1) await answerAndMoveOn(session);
    expect(stateOf(session.controller).phase).toBe('ended');
    expect([...turns]).toEqual([null]);
  });
});

describe('pausing', () => {
  it('during a prompt stops it, and resuming says it again', async () => {
    const session = setUp();
    session.controller.pause();
    expect(session.speech.speaking).toBe(false);
    await settle();
    expect(stateOf(session.controller)).toMatchObject({ paused: true, phase: 'prompting' });

    session.controller.resume();
    await settle();
    expect(stateOf(session.controller).paused).toBe(false);
    expect(session.speech.texts).toHaveLength(2);
    expect(session.speech.texts[1]).toBe(session.speech.texts[0]);
    await finishSpeech(session);
    expect(stateOf(session.controller).phase).toBe('awaiting');
  });

  it('with prompt audio off does not let the old prompt finish', async () => {
    const { controller } = setUp('play', { audio: { prompts: false, feedback: false, volume: 1 } });
    controller.pause();
    await settle();
    expect(stateOf(controller)).toMatchObject({ paused: true, phase: 'prompting' });
  });

  it('during feedback stops the timer, and resuming moves straight on', async () => {
    const session = setUp();
    await finishSpeech(session);
    answer(session);
    session.controller.pause();
    expect(session.speech.speaking).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(PAUSE_MS * 2);
    expect(stateOf(session.controller)).toMatchObject({ paused: true, phase: 'feedback', question_index: 0 });

    session.controller.resume();
    await settle();
    expect(stateOf(session.controller)).toMatchObject({ paused: false, phase: 'prompting', question_index: 1 });
  });

  it('while an answer is being saved loses nothing', async () => {
    const session = setUp();
    await finishSpeech(session);
    const release = session.writer.hold();
    answer(session);
    session.controller.pause();
    session.controller.resume();
    await settle();
    expect(stateOf(session.controller).paused).toBe(true);

    release();
    await settle();
    expect(stateOf(session.controller)).toMatchObject({ paused: false, question_index: 1 });
    expect(session.writer.savedTypes).toEqual(['session_started', 'trial', 'session_paused', 'session_resumed']);
    expect(seqs(session)).toEqual([0, 1, 2, 3]);
  });

  it('resumes once when Resume is pressed twice', async () => {
    const session = setUp();
    session.controller.pause();
    session.controller.resume();
    session.controller.resume();
    await settle();
    expect(session.writer.savedTypes).toEqual(['session_started', 'session_paused', 'session_resumed']);
    expect(session.speech.said).toHaveLength(2);
  });
});

describe('a failed save', () => {
  it('pauses, keeps the answer, and stays paused until a retry works', async () => {
    const session = setUp();
    await finishSpeech(session);
    session.writer.failing = true;
    answer(session);
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({
      saveFailed: true,
      state: { paused: true, phase: 'feedback' },
    });
    expect(unsavedTypes(session)).toEqual(['trial', 'session_paused']);
    expect(session.speech.speaking).toBe(false);

    session.controller.resume();
    await vi.advanceTimersByTimeAsync(PAUSE_MS * 2);
    expect(session.controller.getSnapshot()).toMatchObject({ saveFailed: true, state: { paused: true } });
    expect(unsavedTypes(session)).toEqual(['trial', 'session_paused']);

    session.writer.failing = false;
    session.controller.resume();
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({
      saveFailed: false,
      unsaved: [],
      state: { paused: false, phase: 'prompting', question_index: 1 },
    });
    expect(session.writer.savedTypes).toEqual(['session_started', 'trial', 'session_paused', 'session_resumed']);
    expect(seqs(session)).toEqual([0, 1, 2, 3]);
  });

  it('of the very first event pauses the session too', async () => {
    const deps = fakeDeps();
    deps.writer.failing = true;
    const session = setUp('play', {}, deps);
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({
      saveFailed: true,
      state: { paused: true, phase: 'prompting' },
    });
    expect(session.speech.speaking).toBe(false);

    session.writer.failing = false;
    session.controller.resume();
    await settle();
    expect(session.writer.savedTypes).toEqual(['session_started', 'session_paused', 'session_resumed']);
    expect(session.speech.speaking).toBe(true);
  });

  it('that mends itself still pauses and says why, until the session resumes', async () => {
    const session = setUp();
    await finishSpeech(session);
    session.writer.failing = true;
    session.controller.subscribe(() => {
      if (stateOf(session.controller).paused) session.writer.failing = false;
    });
    answer(session);
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({
      saveFailed: false, unsaved: [], savedLate: true, state: { paused: true },
    });
    expect(seqs(session)).toEqual([0, 1, 2]);

    session.controller.resume();
    await settle();
    session.controller.pause();
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({ savedLate: false, state: { paused: true } });
  });

  it('of the pause itself is reported', async () => {
    const session = setUp();
    await settle();
    session.writer.failing = true;
    session.controller.pause();
    await settle();
    expect(session.controller.getSnapshot().saveFailed).toBe(true);
    expect(unsavedTypes(session)).toEqual(['session_paused']);
  });

  it('that arrives after an earlier pause is still reported', async () => {
    const session = setUp();
    await finishSpeech(session);
    const release = session.writer.hold();
    answer(session);
    session.controller.pause();
    session.writer.failing = true;
    release();
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({ saveFailed: true, state: { paused: true } });
    expect(unsavedTypes(session)).toEqual(['trial', 'session_paused']);
  });

  it('of the last event is kept on the ended session until saving works', async () => {
    const session = setUp();
    for (let i = 0; i < 3; i += 1) await answerAndMoveOn(session);
    await finishSpeech(session);
    answer(session);
    await settle();
    session.writer.failing = true;
    session.speech.finish();
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    expect(session.controller.getSnapshot()).toMatchObject({
      saveFailed: true,
      state: { phase: 'ended', end_reason: 'completed', paused: false },
    });

    session.controller.retrySave();
    await settle();
    expect(session.controller.getSnapshot().saveFailed).toBe(true);
    expect(unsavedTypes(session)).toEqual(['session_ended']);

    session.writer.failing = false;
    session.controller.retrySave();
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({ saveFailed: false, unsaved: [] });
    expect(session.writer.savedTypes.at(-1)).toBe('session_ended');
  });

  it('does not stop the teacher from ending the session', async () => {
    const session = setUp();
    await finishSpeech(session);
    session.writer.failing = true;
    answer(session);
    await settle();
    session.controller.end();
    await settle();
    expect(session.controller.getSnapshot()).toMatchObject({
      saveFailed: true,
      state: { phase: 'ended', end_reason: 'stopped' },
    });
    expect(unsavedTypes(session)).toEqual(['trial', 'session_paused', 'session_ended']);
  });

  it('does not resume a session that was ended during the retry', async () => {
    const session = setUp();
    session.controller.pause();
    await settle();
    const release = session.writer.hold();
    session.controller.resume();
    session.controller.end();
    release();
    await settle();
    expect(stateOf(session.controller).phase).toBe('ended');
    expect(session.writer.savedTypes).toEqual(['session_started', 'session_paused', 'session_ended']);
  });
});

describe('ending', () => {
  it('after the last question says the finished phrase', async () => {
    const session = setUp();
    for (let i = 0; i < 4; i += 1) await answerAndMoveOn(session);
    expect(stateOf(session.controller)).toMatchObject({ phase: 'ended', end_reason: 'completed' });
    expect(session.speech.texts.at(-1)).toBe(phrases.finished);
    expect(session.speech.speaking).toBe(true);
    expect(session.controller.getSnapshot().lastSignal?.signal.type).toBe('session_finished');
    expect(session.writer.savedTypes).toEqual([
      'session_started', 'trial', 'trial', 'trial', 'trial', 'session_ended',
    ]);
  });

  it('is silent when feedback audio is off', async () => {
    const session = setUp('probe', { audio: { prompts: true, feedback: false, volume: 1 } });
    for (let i = 0; i < 4; i += 1) await answerAndMoveOn(session);
    expect(stateOf(session.controller).phase).toBe('ended');
    expect(session.speech.said).toHaveLength(4);
  });

  it.each(['running', 'paused'])('early, while %s, stops speech and says nothing more', async (when) => {
    const session = setUp();
    if (when === 'paused') session.controller.pause();
    session.controller.end();
    await vi.advanceTimersByTimeAsync(PAUSE_MS * 2);
    expect(stateOf(session.controller)).toMatchObject({ phase: 'ended', end_reason: 'stopped' });
    expect(session.speech.speaking).toBe(false);
    expect(session.speech.said).toHaveLength(1);
    expect(session.writer.savedTypes.at(-1)).toBe('session_ended');
  });
});

describe('dispose', () => {
  it('during speech stops it, and the session does not move on', async () => {
    const session = setUp();
    session.controller.dispose();
    expect(session.speech.speaking).toBe(false);
    await settle();
    session.controller.end();
    await settle();
    expect(stateOf(session.controller).phase).toBe('prompting');
    expect(session.writer.savedTypes).toEqual(['session_started']);
  });

  it('during feedback stops the timer', async () => {
    const session = setUp();
    await finishSpeech(session);
    answer(session);
    session.controller.dispose();
    await vi.advanceTimersByTimeAsync(PAUSE_MS * 2);
    expect(stateOf(session.controller).phase).toBe('feedback');
    expect(session.speech.speaking).toBe(false);
  });

  it('while an answer is being saved does not move on when it is saved', async () => {
    const session = setUp();
    await finishSpeech(session);
    const release = session.writer.hold();
    answer(session);
    session.speech.finish();
    await vi.advanceTimersByTimeAsync(PAUSE_MS);
    session.controller.dispose();
    release();
    await settle();
    expect(stateOf(session.controller).phase).toBe('feedback');
    expect(session.speech.speaking).toBe(false);
  });

  it('with prompt audio off leaves the choices closed', async () => {
    const { controller } = setUp('play', { audio: { prompts: false, feedback: false, volume: 1 } });
    controller.dispose();
    await settle();
    expect(stateOf(controller).phase).toBe('prompting');
  });

  it('while Resume is saving leaves the session paused', async () => {
    const session = setUp();
    session.controller.pause();
    await settle();
    const release = session.writer.hold();
    session.controller.resume();
    session.controller.dispose();
    release();
    await settle();
    expect(stateOf(session.controller).paused).toBe(true);
    expect(session.speech.speaking).toBe(false);
  });

  it('while the resume event is being saved does not move on to the next question', async () => {
    const session = setUp();
    await finishSpeech(session);
    answer(session);
    session.controller.pause();
    await settle();
    session.controller.resume();
    const release = holdOnceResumed(session);
    await settle();
    session.controller.dispose();
    release();
    await settle();
    expect(stateOf(session.controller)).toMatchObject({ paused: false, phase: 'feedback' });
    expect(session.speech.speaking).toBe(false);
  });

  it('is for good: someone who subscribes later starts nothing', async () => {
    const session = setUp();
    session.controller.dispose();
    session.controller.subscribe(() => {});
    await settle();
    expect(session.speech.said).toHaveLength(1);
    expect(stateOf(session.controller).phase).toBe('prompting');
  });

  it('adds nothing to the log when a save fails later', async () => {
    const session = setUp();
    session.writer.failing = true;
    session.controller.dispose();
    await settle();
    expect(session.writer.unsaved().map((event) => event.event_type)).toEqual(['session_started']);
  });
});

describe('continuing an interrupted session', () => {
  /** What the next visit finds after the app was closed. */
  async function reopen(first: Session, deps = fakeDeps()) {
    await settle();
    first.controller.dispose();
    return { controller: continueController(deps, { events: first.writer.saved, prior: noProgress }), ...deps };
  }

  it('repeats the open question and logs the resume', async () => {
    const first = setUp();
    const item = question(first.controller).item_id;
    const { controller, speech, writer } = await reopen(first);
    expect(stateOf(controller)).toMatchObject({ paused: false, phase: 'prompting', question_index: 0 });
    expect(speech.texts).toEqual([`Tap the letter ${item}.`]);
    await settle();
    expect(writer.saved).toMatchObject([{ event_type: 'session_resumed', seq: 1 }]);
  });

  it('on a device with no voice writes the prompts, and logs the rest as visual', async () => {
    const first = setUp('probe');
    await answerAndMoveOn(first);
    const { controller, speech, writer } = await reopen(first, { ...fakeDeps(), speech: new FakeSpeech(false) });
    await settle();
    expect(stateOf(controller)).toMatchObject({ phase: 'awaiting', config: { audio: { prompts: false } } });
    expect(speech.said).toEqual([]);
    expect(controller.getSnapshot().speechFailed).toBe(false);

    for (let i = 1; i < 4; i += 1) {
      controller.choose(question(controller).correct_position, 'touch');
      await vi.advanceTimersByTimeAsync(PAUSE_MS);
    }
    const [summary] = summarizeSessions([...first.writer.saved, ...writer.saved]);
    expect(summary).toMatchObject({ status: 'completed', questions_answered: 4, all_audio: false });
    expect(writer.saved.filter((event) => event.event_type === 'trial').map((trial) => trial.prompt_modality))
      .toEqual(['visual', 'visual', 'visual']);
  });

  it('moves on from an answer that was saved, without repeating its feedback', async () => {
    const first = setUp();
    await finishSpeech(first);
    answer(first);
    const { controller, speech } = await reopen(first);
    await settle();
    expect(stateOf(controller)).toMatchObject({ paused: false, phase: 'prompting', question_index: 1 });
    expect(speech.texts).toEqual([`Tap the letter ${question(controller).item_id}.`]);
  });

  it('finishes when the last answer was saved but the end was not', async () => {
    const first = setUp();
    for (let i = 0; i < 3; i += 1) await answerAndMoveOn(first);
    await finishSpeech(first);
    answer(first);
    const { controller, writer } = await reopen(first);
    await settle();
    expect(stateOf(controller)).toMatchObject({ phase: 'ended', end_reason: 'completed' });
    expect(writer.savedTypes).toEqual(['session_resumed', 'session_ended']);
  });
});
