import { openDB, type DBSchema, type IDBPDatabase, type IDBPObjectStore } from 'idb';
import type { LogEvent } from '@/core';
import type { EventStore } from './types';

const DATABASE_VERSION = 1;

interface LogDatabase extends DBSchema {
  events: {
    key: string;
    value: LogEvent;
    indexes: { by_session_seq: [string, number] };
  };
}

type Database = IDBPDatabase<LogDatabase>;
type WritableEvents = IDBPObjectStore<LogDatabase, ['events'], 'events', 'readwrite'>;

/** Keeps one connection, and opens a new one on the next call if the browser or another tab closed it. */
function connectionTo(databaseName: string): () => Promise<Database> {
  let connection: Promise<Database> | null = null;

  function open(): Promise<Database> {
    function forget(): void {
      if (connection === opening) connection = null;
    }
    const opening: Promise<Database> = openDB<LogDatabase>(databaseName, DATABASE_VERSION, {
      upgrade(database) {
        const events = database.createObjectStore('events', { keyPath: 'event_id' });
        events.createIndex('by_session_seq', ['session_id', 'seq'], { unique: true });
      },
      // Another tab wants to upgrade or delete the database and cannot until this one lets go.
      blocking() {
        forget();
        void opening.then((database) => database.close());
      },
      terminated: forget,
    });
    opening.catch(forget);
    return opening;
  }

  return () => (connection ??= open());
}

async function addMissing(store: WritableEvents, events: readonly LogEvent[]): Promise<void> {
  for (const event of events) {
    const alreadyStored = (await store.getKey(event.event_id)) !== undefined;
    if (!alreadyStored) await store.add(event);
  }
}

export async function openEventStore(databaseName = 'gnome-village'): Promise<EventStore> {
  const connect = connectionTo(databaseName);
  await connect();

  return {
    async append(events) {
      if (events.length === 0) return;
      const database = await connect();
      const transaction = database.transaction('events', 'readwrite', { durability: 'strict' });
      const adding = addMissing(transaction.store, events).catch((error: unknown) => {
        // An event the browser cannot store throws without ending the transaction,
        // which would then save the events before it.
        abortIfActive(transaction);
        throw error;
      });
      await Promise.all([adding, transaction.done]);
    },

    async readAll() {
      const database = await connect();
      return database.getAllFromIndex('events', 'by_session_seq');
    },

    async deleteAll() {
      const database = await connect();
      const transaction = database.transaction('events', 'readwrite', { durability: 'strict' });
      await Promise.all([transaction.store.clear(), transaction.done]);
    },
  };
}

function abortIfActive(transaction: { abort: () => void }): void {
  try {
    transaction.abort();
  } catch {
    // It has already been aborted.
  }
}

/** Asks the browser not to evict our data. Never rejects. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
