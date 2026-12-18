import { restoreSession, startSession, step, withoutSpeech } from '@/core';
import type {
  Command, Ctx, LogEvent, Modality, Phrases, PlayProgress, ResolvedConfig, SessionStart, SessionState, Signal,
  Skill, StepResult,
} from '@/core';
import { games } from '@/games';
import type { Clock, LogWriter, Speech } from '@/platform';

/**
 * Runs one session outside React: feeds commands to the core, saves events,
 * plays speech and moves on after feedback. React reads it through
 * useSyncExternalStore.
 */
export interface SessionController {
  subscribe: (listener: () => void) => () => void;
  /** The same object until something changes. */
  getSnapshot: () => SessionSnapshot;
  choose: (index: number, modality: Modality) => void;
  replay: () => void;
  /** Only does something when feedback.advance is "tap" and the answer is saved. */
  next: () => void;
  /** Only does something while the student has a move to choose. The session goes on once it has played out. */
  chooseMove: (move: string) => void;
  pause: () => void;
  /** Tries to save unsaved events first, and stays paused if that fails. */
  resume: () => void;
  end: () => void;
  /** Tries to save unsaved events without resuming. For a session that has ended, which cannot resume. */
  retrySave: () => void;
  /** Stops speech and timers for good. The session stays open in the log unless it has ended. */
  dispose: () => void;
}

export interface SessionSnapshot {
  state: SessionState;
  lastSignal: { id: number; signal: Signal } | null;
  /** The last save failed. The session is paused and nothing has been lost. */
  saveFailed: boolean;
  unsaved: readonly LogEvent[];
  /** A failed save paused the session, and everything has been saved since. Until it resumes. */
  savedLate: boolean;
  /** The latest prompt could not be spoken. */
  speechFailed: boolean;
  /** Feedback is over and the answer is saved, waiting for a tap. */
  waitingForNext: boolean;
  /** A move in the game that this answer has earned and the student chooses, or null. */
  turn: {
    /** When the moves opened, on the monotonic clock. null while they are closed. */
    openSince: number | null;
    /** The move that was chosen. */
    made: string | null;
  } | null;
}

export interface SessionDeps {
  speech: Speech;
  writer: LogWriter;
  clock: Clock;
  newId: Ctx['newId'];
  appVersion: string;
  skill: Skill;
  phrases: Phrases;
}

export function startController(
  deps: SessionDeps,
  session: { config: ResolvedConfig; start: SessionStart },
): SessionController {
  return runSession(deps, (ctx) => startSession(session.config, session.start, ctx));
}

/**
 * Picks up an interrupted session from its events, and resumes it straight away. If this device
 * cannot speak, the rest of the session has written prompts, whatever its logged settings say.
 */
export function continueController(
  deps: SessionDeps,
  session: { events: readonly LogEvent[]; prior: PlayProgress },
): SessionController {
  const restored = restoreSession(session.events, session.prior);
  const state = deps.speech.available ? restored : { ...restored, config: withoutSpeech(restored.config) };
  return runSession(deps, (ctx) => step(state, { type: 'resume' }, ctx));
}

function runSession(deps: SessionDeps, begin: (ctx: Ctx) => StepResult): SessionController {
  const { speech, writer, clock, skill, phrases } = deps;
  const listeners = new Set<() => void>();

  let state: SessionState;
  let snapshot: SessionSnapshot;
  let lastSignal: SessionSnapshot['lastSignal'] = null;
  let saveFailed = false;
  let savedLate = false;
  let speechFailed = false;
  let waitingForNext = false;
  let movesOpenSince: number | null = null;
  /** The latest move, and how many questions were finished by then. Not logged: it says nothing about learning. */
  let latestMove: { after: number; move: string } | null = null;
  let disposed = false;

  /** Goes up whenever the session moves on. Async work compares it to find out whether it is too late to act. */
  let moment = 0;
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the latest save worked. Never rejects. */
  let latestSave: Promise<boolean> = Promise.resolve(true);

  function context(): Ctx {
    return {
      wallTime: clock.wallTime(),
      monotonicMs: clock.monotonicMs(),
      newId: deps.newId,
      appVersion: deps.appVersion,
    };
  }

  function publish(): void {
    const unsaved = writer.unsaved();
    const turn = earnedMoves() ? { openSince: movesOpenSince, made: moveMade() } : null;
    snapshot = { state, lastSignal, saveFailed, unsaved, savedLate, speechFailed, waitingForNext, turn };
    for (const listener of [...listeners]) listener();
  }

  function dispatch(command: Command): void {
    const result = step(state, command, context());
    if (result.state !== state) apply(result, command);
  }

  function apply(result: StepResult, command: Command | null): void {
    leaveMoment();
    state = result.state;
    for (const signal of result.signals) lastSignal = { id: (lastSignal?.id ?? 0) + 1, signal };
    if (result.events.length > 0) latestSave = settled(writer.write(result.events));

    if (command?.type === 'select') acknowledge();
    else if (state.phase === 'ended') announceFinish();
    else carryOn();
    publish();
  }

  function leaveMoment(): void {
    moment += 1;
    clearTimeout(pauseTimer);
    speech.stop();
    waitingForNext = false;
    movesOpenSince = null;
  }

  /** Does whatever the current phase is waiting for. */
  function carryOn(): void {
    if (state.paused) return;
    if (state.phase === 'prompting') prompt();
    if (state.phase === 'feedback') advanceOnceSaved();
  }

  function prompt(): void {
    const at = moment;
    const { audio } = state.config;
    if (!audio.prompts) {
      queueMicrotask(() => {
        if (at === moment) dispatch({ type: 'prompt_finished', heard: false });
      });
      return;
    }
    void speech.speak(spokenPrompt(), { volume: audio.volume }).then((result) => {
      // Every stop made here also moves on, so "stopped" at this point means that something
      // else cut the prompt off. Waiting for it would leave the student stuck.
      if (at !== moment) return;
      speechFailed = result !== 'ended';
      dispatch({ type: 'prompt_finished', heard: !speechFailed });
    });
  }

  function spokenPrompt(): string {
    const itemId = state.questions[state.question_index]?.item_id;
    const item = skill.items.find(({ item_id }) => item_id === itemId);
    if (!item) throw new Error(`The skill has no item "${itemId}".`);
    return item.spoken;
  }

  function acknowledge(): void {
    const at = moment;
    const { feedback } = state.config;
    const spoken = say(feedbackPhrase());
    // Choosing a move is the tap that goes on, so there is no Next as well.
    if (feedback.advance === 'tap' && !earnedMoves()) {
      void latestSave.then((saved) => {
        if (!saved || at !== moment) return;
        waitingForNext = true;
        publish();
      });
      return;
    }
    const waited = new Promise<void>((resolve) => {
      pauseTimer = setTimeout(resolve, feedback.pause_ms);
    });
    void Promise.all([latestSave, spoken, waited]).then(([saved]) => {
      if (saved && at === moment) goOn();
    });
  }

  /** On from an answer: to the moves if the student has one to choose, or else to what comes next. */
  function goOn(): void {
    if (earnedMoves() && moveMade() === null) openMoves();
    else dispatch({ type: 'advance' });
  }

  /** The moves the game has, if the answer being acknowledged has earned one for the student to choose. */
  function earnedMoves() {
    const { phase, session_type, last_response, config, questions_done, questions } = state;
    if (phase !== 'feedback' || session_type !== 'play' || !last_response?.correct) return null;
    const { moves } = games[config.game];
    return config.play.choose_move && moves?.due(questions_done, questions.length) ? moves : null;
  }

  function moveMade(): string | null {
    return latestMove?.after === state.questions_done ? latestMove.move : null;
  }

  function openMoves(): void {
    movesOpenSince = clock.monotonicMs();
    void say(phrases.choose_move);
    publish();
  }

  function chooseMove(move: string): void {
    const moves = earnedMoves();
    if (!moves || movesOpenSince === null) return;
    leaveMoment();
    latestMove = { after: state.questions_done, move };
    pauseTimer = setTimeout(() => dispatch({ type: 'advance' }), moves.durationMs);
    publish();
  }

  function feedbackPhrase(): string {
    if (state.session_type !== 'play') return phrases.neutral;
    return state.last_response?.correct ? phrases.correct : phrases.try_again;
  }

  function say(phrase: string): Promise<unknown> {
    const { audio } = state.config;
    return audio.feedback ? speech.speak(phrase, { volume: audio.volume }) : Promise.resolve();
  }

  function advanceOnceSaved(): void {
    const at = moment;
    void latestSave.then((saved) => {
      if (saved && at === moment) goOn();
    });
  }

  function announceFinish(): void {
    if (state.end_reason === 'completed') void say(phrases.finished);
  }

  /** Turns an attempt to save into whether it worked, and pauses the session if it did not. */
  function settled(attempt: Promise<void>): Promise<boolean> {
    return attempt.then(
      () => saveSettled(true),
      () => saveSettled(false),
    );
  }

  function saveSettled(saved: boolean): boolean {
    savedLate = saved && (saveFailed || savedLate);
    saveFailed = !saved;
    if (saveFailed && !disposed) dispatch({ type: 'pause' });
    publish();
    return saved;
  }

  function resume(): void {
    if (!state.paused) return;
    const at = moment;
    void settled(writer.retry()).then((saved) => {
      if (!saved || at !== moment) return;
      savedLate = false;
      dispatch({ type: 'resume' });
    });
  }

  /** Nothing may start speech or timers again after dispose(). */
  function unlessDisposed<Args extends unknown[]>(action: (...args: Args) => void): (...args: Args) => void {
    return (...args) => {
      if (!disposed) action(...args);
    };
  }

  apply(begin(context()), null);

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    choose: unlessDisposed((choiceIndex, modality) => dispatch({ type: 'select', choiceIndex, modality })),
    replay: unlessDisposed(() => dispatch({ type: 'replay_prompt' })),
    next: unlessDisposed(() => {
      if (waitingForNext) dispatch({ type: 'advance' });
    }),
    chooseMove: unlessDisposed(chooseMove),
    pause: unlessDisposed(() => dispatch({ type: 'pause' })),
    resume: unlessDisposed(resume),
    end: unlessDisposed(() => dispatch({ type: 'end' })),
    retrySave: unlessDisposed(() => void settled(writer.retry())),
    dispose() {
      disposed = true;
      leaveMoment();
    },
  };
}
