import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { resolveConfig, startSession, step, type Command, type LogEvent, type SessionType } from '@/core';
import { content } from './content';

export interface PastSession {
  student?: string;
  type: SessionType;
  /** Start time, UTC. */
  at: string;
  /** Whether each answer was right, in order. In play a wrong one is followed by another try. */
  answers: readonly boolean[];
  /** Left out for a session that was interrupted. */
  end?: boolean;
}

/** The events that the core writes for such a session. */
export function pastSession({ student = 'S-001', type, at, answers, end = false }: PastSession): LogEvent[] {
  let seconds = 0;
  const ctx = () => ({
    wallTime: new Date(Date.parse(at) + seconds++ * 1000).toISOString(),
    monotonicMs: seconds * 1000,
    newId: randomUUID,
    appVersion: '0.1.0',
  });
  const resolved = resolveConfig(content, {
    student_code: student, goal_id: 'g-001', overrides: {}, speech_available: true,
  });
  const started = startSession(
    resolved.config,
    {
      student_code: student,
      session_type: type,
      config_version: resolved.config_version,
      seed: 1,
      utc_offset_minutes: -420,
      prior: { counts: {}, lit: [] },
    },
    ctx(),
  );
  let { state } = started;
  const events = [...started.events];
  const send = (command: Command) => {
    const result = step(state, command, ctx());
    state = result.state;
    events.push(...result.events);
  };
  for (const isRight of answers) {
    const position = state.questions[state.question_index]?.correct_position ?? 0;
    const choiceIndex = isRight ? position : Number(position === 0);
    send({ type: 'prompt_finished', heard: true });
    send({ type: 'select', choiceIndex, modality: 'touch' });
    send({ type: 'advance' });
  }
  if (end) send({ type: 'end' });
  return events;
}

/** Puts sessions in the browser's log and opens the app again, as if they had been played there earlier. */
export async function addPastSessions(page: Page, sessions: readonly PastSession[]): Promise<void> {
  await storeEvents(page, sessions.flatMap(pastSession));
}

/** The same for events as they are, in whatever format. */
export async function storeEvents(page: Page, stored: readonly object[]): Promise<void> {
  await page.evaluate(
    (events) =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open('gnome-village');
        opening.onsuccess = () => {
          const transaction = opening.result.transaction('events', 'readwrite');
          for (const event of events) transaction.objectStore('events').add(event);
          transaction.oncomplete = () => {
            opening.result.close();
            resolve();
          };
          transaction.onerror = () => reject(new Error('The past sessions could not be stored.'));
        };
      }),
    stored,
  );
  await page.reload();
}
