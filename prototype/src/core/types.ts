/** Types shared across layers. Data shapes are inferred from schema.ts; the rest is defined here. */
import type { z } from 'zod';
import type * as s from './schema';

export type ChoiceCount = z.infer<typeof s.choiceCountSchema>;
export type GameId = z.infer<typeof s.gameIdSchema>;
export type Defaults = z.infer<typeof s.defaultsSchema>;
export type Skill = z.infer<typeof s.skillSchema>;
export type SkillItem = Skill['items'][number];
export type Goal = z.infer<typeof s.goalSchema>;
export type Profile = z.infer<typeof s.profileSchema>;
export type Phrases = z.infer<typeof s.phrasesSchema>;
export type Overrides = z.infer<typeof s.overridesSchema>;
export type ResolvedConfig = z.infer<typeof s.resolvedConfigSchema>;

export type SessionType = z.infer<typeof s.sessionTypeSchema>;
export type Modality = z.infer<typeof s.modalitySchema>;
export type VoidReason = z.infer<typeof s.voidReasonSchema>;
export type EndReason = z.infer<typeof s.endReasonSchema>;
export type PromptLevel = z.infer<typeof s.promptLevelSchema>;

export type LogEvent = z.infer<typeof s.logEventSchema>;
export type SessionStartedEvent = z.infer<typeof s.sessionStartedSchema>;
export type TrialEvent = z.infer<typeof s.trialSchema>;
export type SessionEndedEvent = z.infer<typeof s.sessionEndedSchema>;
export type SessionVoidedEvent = z.infer<typeof s.sessionVoidedSchema>;

/** All content files, validated and cross-checked. */
export interface Content {
  defaults: Defaults;
  phrases: Phrases;
  skills: Skill[];
  goals: Goal[];
  profiles: Profile[];
}

export interface ContentProblem {
  /** Path of the file, e.g. "content/goals/g-001.json". */
  file: string;
  /** Path of the field, e.g. "probe.trials_per_item". Empty when the whole file is bad. */
  field: string;
  message: string;
}

// ----------------------------------------------------------- state machine

/** What the outside world supplies on each call. The core never reads a clock itself. */
export interface Ctx {
  /** UTC ISO 8601, e.g. "2026-12-16T15:04:05.678Z". */
  wallTime: string;
  /** A clock that never goes backwards, for response_ms. */
  monotonicMs: number;
  newId: () => string;
  appVersion: string;
}

/** A student's play history for one skill: what has been earned towards lit letters. */
export interface PlayProgress {
  /** Correct first responses without a hint, per item, across play sessions. */
  counts: Readonly<Record<string, number>>;
  /** Items already lit. A lit item never goes out. */
  lit: readonly string[];
}

export interface SessionStart {
  student_code: string;
  session_type: SessionType;
  config_version: string;
  /** Used by play. Baseline and probe always use config.probe.form_seed. */
  seed: number;
  utc_offset_minutes: number;
  /** Earlier play progress. Read by play only. */
  prior: PlayProgress;
}

export interface Question {
  item_id: string;
  /** Item IDs in display order. */
  choices: readonly string[];
  correct_position: number;
}

export type Phase = 'prompting' | 'awaiting' | 'feedback' | 'ended';

/** Immutable: step() returns a new object. Plain data only. */
export interface SessionState {
  readonly session_id: string;
  readonly student_code: string;
  readonly session_type: SessionType;
  readonly goal_id: string;
  readonly skill_id: string;
  readonly seed: number;
  readonly config: ResolvedConfig;
  readonly config_version: string;
  readonly questions: readonly Question[];

  readonly phase: Phase;
  /** While paused, only "resume" and "end" are accepted. The phase underneath is kept. */
  readonly paused: boolean;
  readonly question_index: number;
  /** Wrong responses on the current question. */
  readonly wrong_count: number;
  /** Student-requested replays on the current question so far, across retries. */
  readonly replay_count: number;
  readonly prompt_level: PromptLevel;
  /** A spoken prompt for the current question has been heard since it was asked or resumed. */
  readonly prompt_heard: boolean;
  /** When choices last became selectable, on the monotonic clock. null outside "awaiting". */
  readonly selectable_since_ms: number | null;
  /** The response being acknowledged. Set only in "feedback". */
  readonly last_response: { readonly choice_index: number; readonly correct: boolean } | null;
  /** Questions finished so far in this session (in play: answered correctly in the end). */
  readonly questions_done: number;
  /** Includes this session's own contribution as it happens. */
  readonly progress: PlayProgress;
  readonly end_reason: EndReason | null;
  readonly next_seq: number;
}

export type Command =
  /** `heard` says whether a spoken prompt played to its end. It means nothing when prompts are written. */
  | { type: 'prompt_finished'; heard: boolean }
  | { type: 'select'; choiceIndex: number; modality: Modality }
  | { type: 'replay_prompt' }
  /** Feedback has finished. */
  | { type: 'advance' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'end' };

export type Signal =
  | { type: 'prompt'; itemId: string; level: PromptLevel }
  /** Baseline and probe only: says that an answer was given, never whether it was right. */
  | { type: 'response_recorded' }
  /** Play only. */
  | { type: 'correct'; itemId: string }
  /** Play only. */
  | { type: 'incorrect'; itemId: string }
  /** Play only. */
  | { type: 'item_lit'; itemId: string }
  | { type: 'session_finished'; sessionType: SessionType };

export interface StepResult {
  state: SessionState;
  /** To store, in order. */
  events: LogEvent[];
  /** For the game layer. Never stored. */
  signals: Signal[];
}

// --------------------------------------------------------- computed results

export interface SessionSummary {
  session_id: string;
  student_code: string;
  session_type: SessionType;
  goal_id: string;
  skill_id: string;
  config: ResolvedConfig;
  config_version: string;
  /** UTC. */
  started_at: string;
  utc_offset_minutes: number;
  /** Questions with at least one response. */
  questions_answered: number;
  /** Correct first responses at prompt level 0. */
  correct: number;
  /** correct / questions_answered, or null when nothing was answered. */
  accuracy: number | null;
  status: 'completed' | 'stopped' | 'open';
  void_reason: VoidReason | null;
  /**
   * Time spent on questions. Left out: pauses, time with the app closed, and the moment between the
   * last answer and the end.
   */
  active_ms: number;
  /** True when every trial was prompted by audio. False when there are no trials. */
  all_audio: boolean;
}

export interface GoalStatus {
  met: boolean;
  /** Passing probes in a row, counted back from the latest. Can exceed `needed`. */
  streak: number;
  needed: number;
  /** The accuracy each probe must reach. */
  accuracy_needed: number;
  /** The probes that count, oldest first. */
  probes: SessionSummary[];
  /** The baselines they can be compared with, oldest first. They may be longer or shorter than a probe. */
  baselines: SessionSummary[];
}
