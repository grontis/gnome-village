import type { LogEvent } from '@/core';
import type { EventStore, LogWriter } from './types';

export function createLogWriter(store: Pick<EventStore, 'append'>): LogWriter {
  let queue: readonly LogEvent[] = [];
  let lastAttempt: Promise<void> = Promise.resolve();

  async function saveQueue(): Promise<void> {
    const batch = queue;
    if (batch.length === 0) return;
    await store.append(batch);
    // Events may have joined the queue while this batch was being saved.
    queue = queue.slice(batch.length);
  }

  /** One attempt at a time, each starting when the one before has succeeded or failed. */
  function flush(): Promise<void> {
    const attempt = lastAttempt.then(saveQueue);
    lastAttempt = attempt.catch(() => undefined);
    return attempt;
  }

  return {
    write(events) {
      if (events.length > 0) queue = [...queue, ...events];
      return flush();
    },
    retry: flush,
    unsaved: () => queue,
  };
}
