import { describe, expect, it } from 'vitest';
import type { LogEvent } from '@/core';
import { createLogWriter } from './log-writer';
import { startedEvent, trialEvent } from './test-events';

const e0 = startedEvent();
const e1 = trialEvent(1);
const e2 = trialEvent(2);
const e3 = trialEvent(3);

/** A store whose saves finish only when the test says so. */
function slowStore() {
  const stored: LogEvent[] = [];
  const calls: { events: readonly LogEvent[]; succeed: () => void; fail: () => void }[] = [];
  return {
    stored,
    calls,
    append: (events: readonly LogEvent[]) =>
      new Promise<void>((resolve, reject) => {
        calls.push({
          events,
          succeed: () => {
            stored.push(...events);
            resolve();
          },
          fail: () => reject(new Error('disk full')),
        });
      }),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('createLogWriter', () => {
  it('saves one batch at a time, in order', async () => {
    const store = slowStore();
    const writer = createLogWriter(store);
    const first = writer.write([e0]);
    await settle();
    const second = writer.write([e1, e2]);
    const third = writer.write([e3]);
    await settle();
    expect(store.calls.map((call) => call.events)).toEqual([[e0]]);

    store.calls[0]!.succeed();
    await first;
    await settle();
    store.calls[1]!.succeed();
    await Promise.all([second, third]);

    expect(store.stored).toEqual([e0, e1, e2, e3]);
    expect(writer.unsaved()).toEqual([]);
  });

  it('does not resolve before the events are stored', async () => {
    const store = slowStore();
    const writer = createLogWriter(store);
    let resolved = false;
    const write = writer.write([e0]).then(() => (resolved = true));
    await settle();
    expect(resolved).toBe(false);
    expect(writer.unsaved()).toEqual([e0]);
    store.calls[0]!.succeed();
    await write;
  });

  it('keeps events after a failure and sends them first with the next write', async () => {
    const store = slowStore();
    const writer = createLogWriter(store);
    const failing = writer.write([e0, e1]);
    await settle();
    store.calls[0]!.fail();
    await expect(failing).rejects.toThrow('disk full');
    expect(writer.unsaved()).toEqual([e0, e1]);

    const next = writer.write([e2]);
    await settle();
    expect(store.calls[1]!.events).toEqual([e0, e1, e2]);
    store.calls[1]!.succeed();
    await next;
    expect(writer.unsaved()).toEqual([]);
  });

  it('carries on with events written while a failing save was under way', async () => {
    const store = slowStore();
    const writer = createLogWriter(store);
    const failing = writer.write([e0]);
    await settle();
    const next = writer.write([e1]);
    store.calls[0]!.fail();
    await expect(failing).rejects.toThrow('disk full');
    await settle();
    expect(store.calls[1]!.events).toEqual([e0, e1]);
    store.calls[1]!.succeed();
    await next;
    expect(store.stored).toEqual([e0, e1]);
  });

  it('retries on request, and has nothing to do when everything is saved', async () => {
    const store = slowStore();
    const writer = createLogWriter(store);
    await writer.retry();
    expect(store.calls).toHaveLength(0);

    const failing = writer.write([e0]);
    await settle();
    store.calls[0]!.fail();
    await expect(failing).rejects.toThrow('disk full');
    const retry = writer.retry();
    await settle();
    store.calls[1]!.succeed();
    await retry;
    expect(store.stored).toEqual([e0]);
    expect(writer.unsaved()).toEqual([]);
  });

  it('returns the same unsaved array until it changes', async () => {
    const store = slowStore();
    const writer = createLogWriter(store);
    const empty = writer.unsaved();
    expect(writer.unsaved()).toBe(empty);
    const write = writer.write([e0]);
    const one = writer.unsaved();
    expect(one).not.toBe(empty);
    await settle();
    store.calls[0]!.fail();
    await expect(write).rejects.toThrow('disk full');
    expect(writer.unsaved()).toBe(one);
  });
});
