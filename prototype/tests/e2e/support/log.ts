import type { Page } from '@playwright/test';
import { logEventSchema, type LogEvent, type TrialEvent } from '@/core';
import { expect } from './test';

/** Every stored event, oldest first, read straight from IndexedDB and checked against the schema. */
export async function readLog(page: Page): Promise<LogEvent[]> {
  const stored = await page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const opening = indexedDB.open('gnome-village');
        opening.onerror = () => reject(new Error('The event log could not be opened.'));
        opening.onsuccess = () => {
          const database = opening.result;
          const reading = database.transaction('events').objectStore('events').getAll();
          reading.onerror = () => reject(new Error('The event log could not be read.'));
          reading.onsuccess = () => {
            database.close();
            resolve(reading.result);
          };
        };
      }),
  );
  return stored
    .map((event) => logEventSchema.parse(event))
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp) || a.seq - b.seq);
}

export function trialsOf(log: readonly LogEvent[]): TrialEvent[] {
  return log.filter((event) => event.event_type === 'trial');
}

/** The log of a single session, with nothing missing from start to end. */
export function expectOneWholeSession(log: readonly LogEvent[]): void {
  expect(new Set(log.map((event) => event.session_id)).size).toBe(1);
  expect(log.map((event) => event.seq)).toEqual(log.map((_, index) => index));
  expect(log[0]?.event_type).toBe('session_started');
  expect(log.at(-1)).toMatchObject({ event_type: 'session_ended', reason: 'completed' });
}
