import { upgradeEvents, type LogEvent } from '@/core';
import { createLogWriter, type EventStore, type LogWriter } from '@/platform';

export interface LogSnapshot {
  /** Every known event, saved or not. */
  events: readonly LogEvent[];
  /** Events that the browser failed to save. They are kept until the page closes. */
  unsaved: readonly LogEvent[];
}

/**
 * The whole event log in memory, kept in step with storage. Screens read it
 * without waiting, so that Start can play sound straight from the click.
 */
export interface EventLog {
  subscribe: (listener: () => void) => () => void;
  /** The same object until something changes. */
  getSnapshot: () => LogSnapshot;
  writer: LogWriter;
  deleteAll: () => Promise<void>;
}

export async function openEventLog(store: EventStore): Promise<EventLog> {
  let snapshot: LogSnapshot = { events: upgradeEvents(await store.readAll()), unsaved: [] };
  let queue = createLogWriter(store);
  const listeners = new Set<() => void>();

  function publish(next: LogSnapshot) {
    snapshot = next;
    for (const listener of listeners) listener();
  }

  async function track(saving: Promise<void>) {
    try {
      await saving;
    } catch (error) {
      publish({ ...snapshot, unsaved: [...queue.unsaved()] });
      throw error;
    }
    if (snapshot.unsaved.length) publish({ ...snapshot, unsaved: [] });
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    writer: {
      write(events) {
        publish({ ...snapshot, events: [...snapshot.events, ...events] });
        return track(queue.write(events));
      },
      retry: () => track(queue.retry()),
      unsaved: () => queue.unsaved(),
    },
    async deleteAll() {
      await store.deleteAll();
      queue = createLogWriter(store);
      publish({ events: [], unsaved: [] });
    },
  };
}
