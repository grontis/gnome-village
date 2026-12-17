import type { Clock } from './types';

export const browserClock: Clock = {
  wallTime: () => new Date().toISOString(),
  monotonicMs: () => performance.now(),
  utcOffsetMinutes: () => -new Date().getTimezoneOffset() || 0,
};

export function newId(): string {
  return crypto.randomUUID();
}

/** An unsigned 32-bit integer. */
export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}
