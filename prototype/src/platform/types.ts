import type { LogEvent } from '@/core';

export type SpeakResult =
  | 'ended'
  /** Cut off by stop() or by another speak(). */
  | 'stopped'
  /** Speech failed, or never reported that it ended. */
  | 'failed';

/** Recorded clips can replace browser speech by implementing this. */
export interface Speech {
  /** False when the browser has no on-device English voice. */
  readonly available: boolean;
  /** Always settles and never rejects, so a student is never stuck. Stops whatever is playing first. */
  speak: (text: string, options: { volume: number }) => Promise<SpeakResult>;
  stop: () => void;
}

export interface EventStore {
  /** All or nothing. An event that is already stored is skipped, so retrying is safe. */
  append: (events: readonly LogEvent[]) => Promise<void>;
  /** Every event, grouped by session and in seq order within each. */
  readAll: () => Promise<LogEvent[]>;
  deleteAll: () => Promise<void>;
}

/** Writes events in order and keeps whatever could not be saved. */
export interface LogWriter {
  /** Queues events and saves the whole queue. Rejects if saving fails; the events stay queued. */
  write: (events: readonly LogEvent[]) => Promise<void>;
  /** Tries again to save the queue. Resolves at once if it is empty. */
  retry: () => Promise<void>;
  /** Events not yet saved, oldest first. */
  unsaved: () => readonly LogEvent[];
}

export interface Clock {
  /** UTC ISO 8601 with milliseconds. */
  wallTime: () => string;
  monotonicMs: () => number;
  /** Minutes to add to UTC to get local time. */
  utcOffsetMinutes: () => number;
}
