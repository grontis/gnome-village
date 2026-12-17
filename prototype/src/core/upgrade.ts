import { SCHEMA_VERSION } from './schema';
import type { LogEvent, SessionStartedEvent } from './types';

/**
 * Events as they come out of storage, in the current format. The stored ones are never rewritten.
 * Version 1 had no length of its own for the baseline, and never showed the letter in play.
 */
export function upgradeEvents(stored: readonly LogEvent[]): LogEvent[] {
  return stored.map((event) => {
    if (event.schema_version === SCHEMA_VERSION) return event;
    const upgraded: LogEvent = { ...(event as LogEvent), schema_version: SCHEMA_VERSION };
    return upgraded.event_type === 'session_started' ? upgradeSettings(upgraded) : upgraded;
  });
}

function upgradeSettings(event: SessionStartedEvent): SessionStartedEvent {
  const { config } = event;
  return {
    ...event,
    config: {
      ...config,
      baseline: { trials_per_item: config.probe.trials_per_item },
      play: { ...config.play, show_letter: false },
    },
  };
}
