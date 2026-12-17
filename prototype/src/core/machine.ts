import { addTrial, lightEarned, NO_PROGRESS } from './progress';
import { buildQuestions } from './questions';
import { SCHEMA_VERSION } from './schema';
import type {
  Command, Ctx, EndReason, LogEvent, PlayProgress, PromptLevel, Question, ResolvedConfig, SessionStart,
  SessionStartedEvent, SessionState, SessionType, SessionVoidedEvent, Signal, StepResult, TrialEvent,
  VoidReason,
} from './types';

type SelectCommand = Extract<Command, { type: 'select' }>;
type SessionFacts = Pick<
  SessionState,
  'session_id' | 'student_code' | 'session_type' | 'config_version' | 'config' | 'seed'
>;

// ---------------------------------------------------------------- commands

export function startSession(config: ResolvedConfig, start: SessionStart, ctx: Ctx): StepResult {
  const { student_code, session_type, config_version, utc_offset_minutes, prior } = start;
  const seed = session_type === 'play' ? start.seed : config.probe.form_seed;
  const session_id = ctx.newId();
  const state = firstState(
    { session_id, student_code, session_type, config_version, config, seed },
    prior,
  );
  const event: LogEvent = {
    ...eventBase(state, state.next_seq, ctx),
    event_type: 'session_started',
    goal_id: config.goal_id,
    seed,
    utc_offset_minutes,
    config,
  };
  return recorded(state, event, [promptSignal(state)]);
}

export function step(state: SessionState, command: Command, ctx: Ctx): StepResult {
  if (state.phase === 'ended') return silent(state);
  if (command.type === 'end') return end(state, ctx);
  if (command.type === 'resume') return state.paused ? resume(state, ctx) : silent(state);
  if (state.paused) return silent(state);

  switch (command.type) {
    case 'pause':
      return recorded(
        { ...state, paused: true },
        { ...eventBase(state, state.next_seq, ctx), event_type: 'session_paused' },
      );
    case 'prompt_finished':
      return silent(
        state.phase === 'prompting'
          ? makeSelectable({ ...state, prompt_heard: state.prompt_heard || command.heard }, ctx)
          : state,
      );
    case 'replay_prompt':
      return state.phase === 'awaiting'
        ? prompt({ ...state, replay_count: state.replay_count + 1 })
        : silent(state);
    case 'select':
      return state.phase === 'awaiting' ? select(state, command, ctx) : silent(state);
    case 'advance':
      return state.phase === 'feedback' ? advance(state, ctx) : silent(state);
  }
}

function select(state: SessionState, { choiceIndex, modality }: SelectCommand, ctx: Ctx): StepResult {
  const question = currentQuestion(state);
  const response = question.choices[choiceIndex];
  if (response === undefined) return silent(state);

  const selectableSince = state.selectable_since_ms ?? ctx.monotonicMs;
  const trial: TrialEvent = {
    ...eventBase(state, state.next_seq, ctx),
    event_type: 'trial',
    skill_id: state.skill_id,
    item_id: question.item_id,
    presentation_index: state.question_index,
    choices_shown: [...question.choices],
    response,
    correct: response === question.item_id,
    correct_position: question.correct_position,
    prompt_level: state.prompt_level,
    retry_count: state.wrong_count,
    replay_count: state.replay_count,
    response_ms: Math.max(0, Math.round(ctx.monotonicMs - selectableSince)),
    prompt_modality: promptModality(state),
    input_modality: modality,
  };
  const next = applyTrial(state, trial);
  return recorded(next, trial, responseSignals(state, next, trial));
}

/** Never says whether the answer was right in baseline or probe. */
function responseSignals(before: SessionState, after: SessionState, trial: TrialEvent): Signal[] {
  if (before.session_type !== 'play') return [{ type: 'response_recorded' }];
  const itemId = trial.item_id;
  if (!trial.correct) return [{ type: 'incorrect', itemId }];
  const justLit = after.progress.lit.includes(itemId) && !before.progress.lit.includes(itemId);
  return justLit
    ? [{ type: 'correct', itemId }, { type: 'item_lit', itemId }]
    : [{ type: 'correct', itemId }];
}

function advance(state: SessionState, ctx: Ctx): StepResult {
  if (allDone(state)) return end(state, ctx);
  const next = afterFeedback(state);
  const isUnhintedRetry = next.question_index === state.question_index && next.prompt_level === 0;
  // Repeating the prompt here would be a level 1 hint that the log does not show.
  return isUnhintedRetry ? silent(makeSelectable(next, ctx)) : prompt(next);
}

function resume(state: SessionState, ctx: Ctx): StepResult {
  const event: LogEvent = {
    ...eventBase(state, state.next_seq, ctx),
    event_type: 'session_resumed',
  };
  const resumed: SessionState = { ...state, paused: false };
  if (state.phase === 'feedback') return recorded(resumed, event);
  // The prompt plays again, and what counts is whether it is heard this time.
  const prompted = prompt({ ...resumed, prompt_heard: false });
  return recorded(prompted.state, event, prompted.signals);
}

function end(state: SessionState, ctx: Ctx): StepResult {
  const reason = allDone(state) ? 'completed' : 'stopped';
  return recorded(
    endedState(state, reason),
    { ...eventBase(state, state.next_seq, ctx), event_type: 'session_ended', reason },
    [{ type: 'session_finished', sessionType: state.session_type }],
  );
}

// ------------------------------------------------------------------ states

function firstState(facts: SessionFacts, prior: PlayProgress): SessionState {
  const { session_id, student_code, session_type, config_version, config, seed } = facts;
  return {
    session_id,
    student_code,
    session_type,
    goal_id: config.goal_id,
    skill_id: config.skill_id,
    seed,
    config,
    config_version,
    questions: buildQuestions(config, session_type, seed),
    phase: 'prompting',
    paused: false,
    question_index: 0,
    wrong_count: 0,
    replay_count: 0,
    prompt_level: 0,
    prompt_heard: false,
    selectable_since_ms: null,
    last_response: null,
    questions_done: 0,
    progress: session_type === 'play' ? lightEarned(prior, config.play.light_after) : NO_PROGRESS,
    end_reason: null,
    next_seq: 0,
  };
}

function makeSelectable(state: SessionState, ctx: Ctx): SessionState {
  return { ...state, phase: 'awaiting', selectable_since_ms: ctx.monotonicMs };
}

/** The state once a response has been given. Restoring runs the logged responses through this too. */
function applyTrial(state: SessionState, trial: TrialEvent): SessionState {
  const isFinished = finishesQuestion(state.session_type, trial.correct);
  return {
    ...state,
    phase: 'feedback',
    question_index: trial.presentation_index,
    wrong_count: trial.retry_count + (trial.correct ? 0 : 1),
    replay_count: trial.replay_count,
    prompt_level: trial.prompt_level,
    prompt_heard: trial.prompt_modality === 'audio' || trial.prompt_modality === 'both',
    selectable_since_ms: null,
    last_response: {
      choice_index: trial.choices_shown.indexOf(trial.response),
      correct: trial.correct,
    },
    questions_done: state.questions_done + (isFinished ? 1 : 0),
    progress:
      state.session_type === 'play'
        ? addTrial(state.progress, trial, state.config.play.light_after)
        : state.progress,
  };
}

/** The same question again, with any hint now due, or else the next question. */
function afterFeedback(state: SessionState): SessionState {
  const open: SessionState = { ...state, phase: 'prompting', last_response: null };
  if (!finishesQuestion(state.session_type, state.last_response?.correct ?? false)) {
    return { ...open, prompt_level: hintLevel(state.config.play, state.wrong_count) };
  }
  return {
    ...open,
    question_index: state.question_index + 1,
    wrong_count: 0,
    replay_count: 0,
    prompt_level: 0,
    prompt_heard: false,
  };
}

/**
 * No question is open any more, so everything about the current one is cleared.
 * The log cannot say what was showing at the end, and this way it need not.
 */
function endedState(state: SessionState, reason: EndReason): SessionState {
  return {
    ...state,
    phase: 'ended',
    paused: false,
    question_index: Math.min(state.questions_done, state.questions.length - 1),
    wrong_count: 0,
    replay_count: 0,
    prompt_level: 0,
    prompt_heard: false,
    selectable_since_ms: null,
    last_response: null,
    end_reason: reason,
  };
}

// ------------------------------------------------------------------- rules

/** Baseline and probe take one response. Play goes on until the answer is right. */
function finishesQuestion(type: SessionType, correct: boolean): boolean {
  return type !== 'play' || correct;
}

function hintLevel({ hint_1_after, hint_2_after }: ResolvedConfig['play'], wrong: number): PromptLevel {
  if (hint_2_after !== null && wrong >= hint_2_after) return 2;
  if (hint_1_after !== null && wrong >= hint_1_after) return 1;
  return 0;
}

function promptModality(state: SessionState): TrialEvent['prompt_modality'] {
  const heard = state.config.audio.prompts && state.prompt_heard;
  if (showsLetter(state)) return heard ? 'both' : 'visual';
  return heard ? 'audio' : 'none';
}

/**
 * Whether the prompt is in writing. Baseline and probe show the letter only when nothing can be
 * spoken, whatever the play settings say.
 */
export function showsLetter({ config, session_type }: Pick<SessionState, 'config' | 'session_type'>): boolean {
  return !config.audio.prompts || (session_type === 'play' && config.play.show_letter);
}

function allDone(state: SessionState): boolean {
  return state.questions_done === state.questions.length;
}

function currentQuestion(state: SessionState): Question {
  const question = state.questions[state.question_index];
  if (!question) throw new Error(`Session ${state.session_id} has no question ${state.question_index}.`);
  return question;
}

// ----------------------------------------------------------------- results

function eventBase(
  session: Pick<SessionState, 'student_code' | 'session_id' | 'session_type' | 'config_version'>,
  seq: number,
  ctx: Ctx,
) {
  return {
    event_id: ctx.newId(),
    schema_version: SCHEMA_VERSION,
    student_code: session.student_code,
    session_id: session.session_id,
    session_type: session.session_type,
    seq,
    timestamp: ctx.wallTime,
    app_version: ctx.appVersion,
    config_version: session.config_version,
  } as const;
}

/** Nothing to store and nothing to tell the game. */
function silent(state: SessionState): StepResult {
  return { state, events: [], signals: [] };
}

function recorded(state: SessionState, event: LogEvent, signals: Signal[] = []): StepResult {
  return { state: { ...state, next_seq: event.seq + 1 }, events: [event], signals };
}

function prompt(state: SessionState): StepResult {
  const prompting: SessionState = { ...state, phase: 'prompting', selectable_since_ms: null };
  return { state: prompting, events: [], signals: [promptSignal(prompting)] };
}

function promptSignal(state: SessionState): Signal {
  return { type: 'prompt', itemId: currentQuestion(state).item_id, level: state.prompt_level };
}

// --------------------------------------------------------------- from a log

/**
 * Rebuilds an interrupted session from its own events. The result is paused;
 * "resume" continues it and "end" stops it.
 * @param prior play progress from the student's other sessions
 */
export function restoreSession(events: readonly LogEvent[], prior: PlayProgress): SessionState {
  const log = inOrder(events);
  const trials = log.filter((event) => event.event_type === 'trial');
  const state: SessionState = {
    ...trials.reduce(applyTrial, firstState(startOf(log), prior)),
    next_seq: nextSeq(log),
  };
  const ended = log.find((event) => event.event_type === 'session_ended');
  if (ended) return endedState(state, ended.reason);

  // The log does not say when feedback finished. If a response is the last
  // event, its feedback may still have been showing. If a pause came after it,
  // treat the question that follows as open: that repeats its prompt on resume,
  // and a pause during feedback would have moved on to it anyway.
  const hasMovedOn = trials.length > 0 && log.at(-1)?.event_type !== 'trial' && !allDone(state);
  return { ...(hasMovedOn ? afterFeedback(state) : state), paused: true };
}

/** The event that voids a finished session. Throws if it is still open or already voided. */
export function voidSession(events: readonly LogEvent[], reason: VoidReason, ctx: Ctx): SessionVoidedEvent {
  const log = inOrder(events);
  const started = startOf(log);
  if (!log.some((event) => event.event_type === 'session_ended')) {
    throw new Error('This session is still open. End it before voiding it.');
  }
  if (log.some((event) => event.event_type === 'session_voided')) {
    throw new Error('This session is already voided.');
  }
  return { ...eventBase(started, nextSeq(log), ctx), event_type: 'session_voided', reason };
}

function inOrder(events: readonly LogEvent[]): LogEvent[] {
  return [...events].sort((a, b) => a.seq - b.seq);
}

function nextSeq(log: readonly LogEvent[]): number {
  return (log.at(-1)?.seq ?? -1) + 1;
}

function startOf(log: readonly LogEvent[]): SessionStartedEvent {
  const started = log.find((event) => event.event_type === 'session_started');
  if (!started) throw new Error('These events have no session_started, so the session cannot be read.');
  return started;
}
