/** Stand-ins for the platform, for tests only. */
import type { LogEvent, PlayProgress, ResolvedConfig, SessionStart, SessionType } from '@/core';
import type { Clock, LogWriter, SpeakResult, Speech } from '@/platform';
import type { SessionDeps } from './controller';

/** Speech that lasts until the test says otherwise. */
export class FakeSpeech implements Speech {
  readonly said: { text: string; volume: number }[] = [];
  private current: ((result: SpeakResult) => void) | null = null;

  constructor(readonly available = true) {}

  speak = (text: string, { volume }: { volume: number }): Promise<SpeakResult> => {
    this.stop();
    this.said.push({ text, volume });
    return new Promise((resolve) => {
      this.current = resolve;
    });
  };

  stop = (): void => this.finish('stopped');

  finish(result: SpeakResult = 'ended'): void {
    this.current?.(result);
    this.current = null;
  }

  get speaking(): boolean {
    return this.current !== null;
  }

  get texts(): string[] {
    return this.said.map(({ text }) => text);
  }
}

/** Behaves like the real writer: one attempt at a time, and each attempt saves the whole queue. */
export class FakeWriter implements LogWriter {
  readonly saved: LogEvent[] = [];
  failing = false;
  private queue: readonly LogEvent[] = [];
  private lastAttempt: Promise<void> = Promise.resolve();
  private gate: Promise<void> = Promise.resolve();

  write = (events: readonly LogEvent[]): Promise<void> => {
    this.queue = [...this.queue, ...events];
    return this.retry();
  };

  retry = (): Promise<void> => {
    const attempt = this.lastAttempt.then(() => this.saveQueue());
    this.lastAttempt = attempt.catch(() => undefined);
    return attempt;
  };

  unsaved = (): readonly LogEvent[] => this.queue;

  /** Attempts that start from now on wait until the returned function is called. */
  hold(): () => void {
    let release = () => {};
    this.gate = new Promise((resolve) => {
      release = resolve;
    });
    return release;
  }

  get savedTypes(): string[] {
    return this.saved.map((event) => event.event_type);
  }

  private async saveQueue(): Promise<void> {
    const batch = this.queue;
    await this.gate;
    if (this.failing) throw new Error('The disk is full');
    this.saved.push(...batch);
    this.queue = this.queue.slice(batch.length);
  }
}

const clock: Clock = {
  wallTime: () => new Date().toISOString(),
  monotonicMs: () => performance.now(),
  utcOffsetMinutes: () => 0,
};

export const phrases = {
  correct: 'Yes, you found it!',
  try_again: 'Try again.',
  neutral: 'Thank you.',
  choose_move: 'Choose a move!',
  finished: 'All done. Thank you for playing!',
};

export interface FakeDeps extends SessionDeps {
  speech: FakeSpeech;
  writer: FakeWriter;
}

export function fakeDeps(): FakeDeps {
  return {
    speech: new FakeSpeech(),
    writer: new FakeWriter(),
    clock,
    newId: () => crypto.randomUUID(),
    appVersion: '0.0.0-test',
    skill: {
      skill_id: 'letters',
      name: 'Letters',
      items: ['A', 'B', 'C', 'D'].map((id) => ({ item_id: id, label: id, spoken: `Tap the letter ${id}.` })),
    },
    phrases,
  };
}

/** Four questions in every kind of session. */
export function testConfig(changes: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return {
    goal_id: 'g-001',
    skill_id: 'letters',
    items: ['A', 'B', 'C', 'D'],
    distractor_pool: ['A', 'B', 'C', 'D'],
    choices_shown: 3,
    baseline: { trials_per_item: 1 },
    probe: { trials_per_item: 1, form_seed: 1 },
    mastery: { accuracy: 0.8, consecutive_probes: 3 },
    play: { questions_per_session: 4, hint_1_after: 1, hint_2_after: 2, light_after: 3, show_letter: false, choose_move: false },
    feedback: { advance: 'auto', pause_ms: 1500 },
    input: { uses_switch: false, repeat_guard_ms: 0 },
    display: { choices: 3, target_size: 'large', motion: 'full' },
    audio: { prompts: true, feedback: true, volume: 0.5 },
    game: 'gnome-village',
    ...changes,
  };
}

export const noProgress: PlayProgress = { counts: {}, lit: [] };

export function testStart(session_type: SessionType = 'play', prior = noProgress): SessionStart {
  return { student_code: 'S-001', session_type, config_version: 'cfg-1', seed: 7, utc_offset_minutes: 0, prior };
}
