// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { forceCloseDatabase } from 'fake-indexeddb';
import { deleteDB, openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LogEvent } from '@/core';
import { openEventStore, requestPersistentStorage } from './event-store';
import { SESSION_A, SESSION_B, startedEvent, trialEvent } from './test-events';

let databaseName: string;
let testNumber = 0;
beforeEach(() => {
  databaseName = `test-${++testNumber}`;
});

/** The raw connections the store opens, so a test can break them as the browser would. */
function watchConnections(): IDBDatabase[] {
  const connections: IDBDatabase[] = [];
  const open = indexedDB.open.bind(indexedDB);
  vi.spyOn(indexedDB, 'open').mockImplementation((...args) => {
    const request = open(...args);
    request.addEventListener('success', () => connections.push(request.result));
    return request;
  });
  return connections;
}

describe('append and readAll', () => {
  it('groups events by session, in seq order within each', async () => {
    const store = await openEventStore(databaseName);
    const b0 = startedEvent(SESSION_B);
    const b1 = trialEvent(1, { session_id: SESSION_B });
    const a0 = startedEvent(SESSION_A);
    const a2 = trialEvent(2);
    const a10 = trialEvent(10);

    await store.append([b0, a10]);
    await store.append([a2, b1, a0]);

    expect(await store.readAll()).toEqual([a0, a2, a10, b0, b1]);
  });

  it('keeps events after the store is opened again', async () => {
    await (await openEventStore(databaseName)).append([startedEvent()]);
    expect(await (await openEventStore(databaseName)).readAll()).toEqual([startedEvent()]);
  });

  it('skips events that are already stored and saves the rest', async () => {
    const store = await openEventStore(databaseName);
    await store.append([startedEvent(), trialEvent(1)]);
    await store.append([startedEvent(), trialEvent(1, { response: 'B' }), trialEvent(2)]);
    expect(await store.readAll()).toEqual([startedEvent(), trialEvent(1), trialEvent(2)]);
  });

  it('stores nothing when a different event already has the same place in the session', async () => {
    const store = await openEventStore(databaseName);
    await store.append([startedEvent(), trialEvent(1)]);
    const clash = trialEvent(1, { event_id: '0c000000-0000-4000-8000-000000000000' });

    await expect(store.append([trialEvent(2), clash])).rejects.toThrow();

    expect(await store.readAll()).toEqual([startedEvent(), trialEvent(1)]);
  });

  it('stores nothing when an event cannot be stored at all', async () => {
    const store = await openEventStore(databaseName);
    const unstorable = { ...trialEvent(1), response: () => 'B' } as unknown as LogEvent;

    await expect(store.append([startedEvent(), unstorable, trialEvent(2)])).rejects.toThrow();

    expect(await store.readAll()).toEqual([]);
  });

  it('rejects when the transaction fails after every event was accepted', async () => {
    const store = await openEventStore(databaseName);
    const add = IDBObjectStore.prototype.add;
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args) {
      const request = add.apply(this, args);
      request.addEventListener('success', () => this.transaction.abort());
      return request;
    });

    await expect(store.append([startedEvent()])).rejects.toThrow();

    expect(await store.readAll()).toEqual([]);
  });

  it('asks for strict durability', async () => {
    const store = await openEventStore(databaseName);
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction');
    await store.append([startedEvent()]);
    expect(transaction).toHaveBeenCalledExactlyOnceWith('events', 'readwrite', { durability: 'strict' });
  });
});

describe('deleteAll', () => {
  it('clears everything, and the store still works', async () => {
    const store = await openEventStore(databaseName);
    await store.append([startedEvent(), trialEvent(1)]);
    await store.deleteAll();
    expect(await store.readAll()).toEqual([]);
    await store.append([startedEvent()]);
    expect(await store.readAll()).toEqual([startedEvent()]);
  });
});

describe('losing the connection', () => {
  it('reopens after the browser closes the database', async () => {
    const connections = watchConnections();
    const store = await openEventStore(databaseName);
    await store.append([startedEvent()]);

    const closed = new Promise((resolve) => connections[0]!.addEventListener('close', resolve));
    forceCloseDatabase(connections[0] as unknown as Parameters<typeof forceCloseDatabase>[0]);
    await closed;

    await store.append([trialEvent(1)]);
    expect(await store.readAll()).toEqual([startedEvent(), trialEvent(1)]);
    expect(connections).toHaveLength(2);
  });

  it('lets another tab delete the database, then starts again', async () => {
    const store = await openEventStore(databaseName);
    await store.append([startedEvent()]);

    await deleteDB(databaseName);

    await store.append([trialEvent(1)]);
    expect(await store.readAll()).toEqual([trialEvent(1)]);
  });

  it('lets another tab upgrade, and then rejects instead of hanging', async () => {
    const store = await openEventStore(databaseName);
    const newer = await openDB(databaseName, 2);
    await expect(store.append([startedEvent()])).rejects.toThrow();
    newer.close();
  });
});

describe('requestPersistentStorage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([true, false])('passes on the answer %s from the browser', async (answer) => {
    vi.stubGlobal('navigator', { storage: { persist: () => Promise.resolve(answer) } });
    expect(await requestPersistentStorage()).toBe(answer);
  });

  it('answers false when the request fails or is not supported', async () => {
    vi.stubGlobal('navigator', { storage: { persist: () => Promise.reject(new Error('no')) } });
    expect(await requestPersistentStorage()).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(await requestPersistentStorage()).toBe(false);
  });
});
