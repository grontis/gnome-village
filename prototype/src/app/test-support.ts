/** Shared by the tests of the teacher's screens. Uses the real core and the real content files. */
import { vi } from 'vitest';
import { startSession, step, type Command, type LogEvent, type SessionType } from '@/core';
import type { EventStore, Speech } from '@/platform';
import { loadContent } from './content';
import { openEventLog } from './event-log';
import { coreCtx, resolveFor, type Services } from './services';

/** jsdom has the dialog element without its methods. */
export function addDialogMethods(): void {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
}

export function fakeStore(initial: readonly LogEvent[] = []) {
  let events = [...initial];
  const store = {
    failing: false,
    append: async (added: readonly LogEvent[]) => {
      if (store.failing) throw new Error('disk full');
      events.push(...added);
    },
    readAll: async () => [...events],
    deleteAll: async () => {
      if (store.failing) throw new Error('disk full');
      events = [];
    },
  };
  return store satisfies EventStore;
}

export function fakeSpeech(available = true): Speech {
  return { available, speak: vi.fn(async () => 'ended' as const), stop: vi.fn() };
}

export function bundledContent() {
  const loaded = loadContent();
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.problems));
  return loaded.content;
}

export async function fakeServices(options: {
  store?: EventStore;
  speech?: Speech;
  savedOverrides?: Services['savedOverrides'];
} = {}) {
  let seconds = 0;
  return {
    content: bundledContent(),
    log: await openEventLog(options.store ?? fakeStore()),
    speech: options.speech ?? fakeSpeech(),
    clock: {
      wallTime: () => new Date(Date.UTC(2026, 11, 16, 20, 0, seconds++)).toISOString(),
      monotonicMs: () => seconds * 1000,
      utcOffsetMinutes: () => -420,
    },
    newId: () => crypto.randomUUID(),
    randomSeed: () => 7,
    appVersion: 'test',
    savedOverrides: options.savedOverrides ?? {},
    saveOverrides: vi.fn((): boolean => true),
  } satisfies Services;
}

/** The events of one session as the core writes them. `answers` says which first answers are right. */
export function sessionEvents(
  services: Services,
  { student = 'S-001', type, at, answers = [], end = true }: {
    student?: string;
    type: SessionType;
    /** Start time, UTC. */
    at: string;
    answers?: readonly boolean[];
    end?: boolean;
  },
): LogEvent[] {
  const ctx = { ...coreCtx(services), wallTime: at };
  const { config, config_version } = resolveFor(services, { student_code: student, goal_id: 'g-001' }, {});
  const started = startSession(
    config,
    {
      student_code: student,
      session_type: type,
      config_version,
      seed: 1,
      utc_offset_minutes: -420,
      prior: { counts: {}, lit: [] },
    },
    ctx,
  );
  let { state } = started;
  const events = [...started.events];
  function send(command: Command) {
    const result = step(state, command, ctx);
    state = result.state;
    events.push(...result.events);
  }
  for (const right of answers) {
    const position = state.questions[state.question_index]?.correct_position ?? 0;
    const wrong = position === 0 ? 1 : 0;
    send({ type: 'prompt_finished', heard: true });
    send({ type: 'select', choiceIndex: right ? position : wrong, modality: 'mouse' });
    send({ type: 'advance' });
  }
  if (end) send({ type: 'end' });
  return events;
}
