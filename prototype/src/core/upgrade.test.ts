import { describe, expect, it } from 'vitest';
import { restoreSession } from './machine';
import { summarizeSessions } from './results';
import { logEventSchema } from './schema';
import { CONFIG, deepFreeze, NOTHING_LIT, Runner } from './testing';
import type { LogEvent, SessionType } from './types';
import { upgradeEvents } from './upgrade';

/** The events as an older version of the format stored them. */
function inVersion(schema_version: 1 | 2, events: readonly LogEvent[]): LogEvent[] {
  return events.map((event) => {
    const old = { ...structuredClone(event), schema_version };
    if (old.event_type === 'session_started') {
      Reflect.deleteProperty(old.config.play, 'choose_move');
      if (schema_version === 1) {
        Reflect.deleteProperty(old.config, 'baseline');
        Reflect.deleteProperty(old.config.play, 'show_letter');
      }
    }
    return old as unknown as LogEvent;
  });
}

function interrupted(type: SessionType) {
  const run = new Runner(type);
  for (const correct of [true, true, true]) {
    run.answer(correct);
    run.send('advance');
  }
  return run;
}

describe('upgradeEvents', () => {
  it.each(['baseline', 'probe', 'play'] as const)('reads an old %s as it really ran', (type) => {
    const run = interrupted(type);
    const stored = deepFreeze(inVersion(1, run.events));
    expect(logEventSchema.safeParse(stored[0]).success).toBe(false);

    const upgraded = upgradeEvents(stored);
    for (const event of upgraded) expect(logEventSchema.safeParse(event).error).toBeUndefined();
    // CONFIG has the values that version 1 stood for: a baseline as long as the probe, and neither a
    // letter shown nor a move to choose.
    expect(upgraded).toEqual(run.events);
    expect(restoreSession(upgraded, NOTHING_LIT).questions).toEqual(run.state.questions);
    expect(summarizeSessions(upgraded)).toEqual(summarizeSessions(run.events));
  });

  it('takes the length of an old baseline from its probe settings', () => {
    const [started] = inVersion(1, interrupted('baseline').events);
    if (started?.event_type !== 'session_started') throw new Error('No start');
    const longer = { ...started, config: { ...started.config, probe: { ...CONFIG.probe, trials_per_item: 5 } } };
    expect(restoreSession(upgradeEvents([longer]), NOTHING_LIT).questions).toHaveLength(20);
  });

  it('keeps every setting that version 2 already had', () => {
    const config = { ...CONFIG, baseline: { trials_per_item: 10 }, play: { ...CONFIG.play, show_letter: true } };
    const { events } = new Runner('play', config);
    expect(upgradeEvents(inVersion(2, events))).toEqual(events);
  });

  it('leaves current events alone', () => {
    const { events } = interrupted('play');
    expect(upgradeEvents(events)[0]).toBe(events[0]);
  });
});
