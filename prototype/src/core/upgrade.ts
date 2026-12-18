import { SCHEMA_VERSION } from './schema';
import type { LogEvent, SessionStartedEvent } from './types';

/**
 * Events as they come out of storage, in the current format. The stored ones are never rewritten.
 * Version 1 had no length of its own for the baseline, and never showed the letter in play. Neither
 * version 1 nor 2 let the student choose a move.
 */
export function upgradeEvents(stored: readonly LogEvent[]): LogEvent[] {
  return stored.map((event) => {
    const version: number = event.schema_version;
    if (version === SCHEMA_VERSION) return event;
    const upgraded: LogEvent = { ...(event as LogEvent), schema_version: SCHEMA_VERSION };
    return upgraded.event_type === 'session_started' ? upgradeSettings(upgraded, version) : upgraded;
  });
}

function upgradeSettings(event: SessionStartedEvent, version: number): SessionStartedEvent {
  const { config } = event;
  if (version > 1) return { ...event, config: { ...config, play: { ...config.play, choose_move: false } } };
  return {
    ...event,
    config: {
      ...config,
      baseline: { trials_per_item: config.probe.trials_per_item },
      play: { ...config.play, show_letter: false, choose_move: false },
    },
  };
}
