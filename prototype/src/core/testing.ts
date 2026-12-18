/** Helpers for the core's own tests. Nothing in the app imports this. */
/* eslint-disable no-restricted-globals -- World stands in for the clock that the app passes through Ctx. */
import { startSession, step } from './machine';
import type {
  Command, Ctx, LogEvent, PlayProgress, ResolvedConfig, SessionStart, SessionState, SessionType, Signal,
  StepResult, TrialEvent,
} from './types';

export const CONFIG: ResolvedConfig = {
  goal_id: 'g-001',
  skill_id: 'letters',
  items: ['A', 'B', 'C', 'D'],
  distractor_pool: ['A', 'B', 'C', 'D'],
  choices_shown: 3,
  baseline: { trials_per_item: 2 },
  probe: { trials_per_item: 2, form_seed: 1 },
  mastery: { accuracy: 0.8, consecutive_probes: 3 },
  play: { questions_per_session: 8, hint_1_after: 1, hint_2_after: 2, light_after: 3, show_letter: false, choose_move: false },
  feedback: { advance: 'auto', pause_ms: 1500 },
  input: { uses_switch: false, repeat_guard_ms: 300 },
  display: { choices: 3, target_size: 'large', motion: 'full' },
  audio: { prompts: true, feedback: true, volume: 1 },
  game: 'gnome-village',
};

export const NOTHING_LIT: PlayProgress = { counts: {}, lit: [] };

export function withPlay(play: Partial<ResolvedConfig['play']>): ResolvedConfig {
  return { ...CONFIG, play: { ...CONFIG.play, ...play } };
}

/** A clock the test moves by hand, and IDs that count up. */
export class World {
  now = 1000;
  private ids = 0;
  private readonly startedAt: number;

  constructor(wallStart = '2026-12-16T15:00:00.000Z') {
    this.startedAt = Date.parse(wallStart) - this.now;
    // Keeps the IDs of two worlds apart when their logs are put together.
    this.ids = Math.round(Date.parse(wallStart) / 1000) * 1000;
  }

  ctx(): Ctx {
    return {
      wallTime: new Date(this.startedAt + this.now).toISOString(),
      monotonicMs: this.now,
      newId: () => `00000000-0000-4000-8000-${String((this.ids += 1)).padStart(12, '0').slice(-12)}`,
      appVersion: '0.1.0',
    };
  }
}

/** Runs one session and keeps everything it returned. */
export class Runner {
  state: SessionState;
  readonly events: LogEvent[] = [];
  readonly signals: Signal[] = [];
  readonly world: World;

  constructor(
    type: SessionType,
    config: ResolvedConfig = CONFIG,
    options: { start?: Partial<SessionStart>; world?: World } = {},
  ) {
    this.world = options.world ?? new World();
    const start: SessionStart = {
      student_code: 'S-001',
      session_type: type,
      config_version: 'cfg-test',
      seed: 42,
      utc_offset_minutes: -420,
      prior: NOTHING_LIT,
      ...options.start,
    };
    const result = startSession(config, start, this.world.ctx());
    this.state = result.state;
    this.keep(result);
  }

  send(command: Command | Command['type']): StepResult {
    const result = step(this.state, toCommand(command), this.world.ctx());
    this.state = result.state;
    this.keep(result);
    return result;
  }

  /** Waits for the prompt to finish if it is playing, then picks the right or a wrong choice. */
  answer(correct: boolean, { heard = true } = {}): StepResult {
    if (this.state.phase === 'prompting') this.send({ type: 'prompt_finished', heard });
    const { correct_position, choices } = this.question;
    const choiceIndex = correct ? correct_position : (correct_position + 1) % choices.length;
    return this.send({ type: 'select', choiceIndex, modality: 'touch' });
  }

  /** Answers the rest of the questions, each right the first time or (in play) after one wrong try. */
  finish(isCorrect: (questionIndex: number) => boolean = () => true): this {
    while (this.state.phase !== 'ended') {
      const index = this.state.question_index;
      const correct = isCorrect(index);
      this.answer(correct);
      this.send('advance');
      if (!correct && this.state.session_type === 'play') {
        this.answer(true);
        this.send('advance');
      }
    }
    return this;
  }

  get question() {
    const question = this.state.questions[this.state.question_index];
    if (!question) throw new Error('No current question');
    return question;
  }

  get trials(): TrialEvent[] {
    return this.events.filter((event) => event.event_type === 'trial');
  }

  get lastTrial(): TrialEvent {
    const trial = this.trials.at(-1);
    if (!trial) throw new Error('No trial yet');
    return trial;
  }

  private keep({ events, signals }: StepResult): void {
    this.events.push(...events);
    this.signals.push(...signals);
  }
}

function toCommand(command: Command | Command['type']): Command {
  if (typeof command !== 'string') return command;
  if (command === 'select') return { type: 'select', choiceIndex: 0, modality: 'touch' };
  if (command === 'prompt_finished') return { type: 'prompt_finished', heard: true };
  return { type: command };
}

/** Makes any later change to the value throw. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}
