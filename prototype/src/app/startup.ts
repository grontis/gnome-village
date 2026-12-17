import { overridesSchema, type ContentProblem } from '@/core';
import {
  browserClock, claimOnlyTab, createBrowserSpeech, loadOverrides, newId, openEventStore, randomSeed,
  requestPersistentStorage, saveOverrides,
} from '@/platform';
import { loadContent } from './content';
import { openEventLog, type EventLog } from './event-log';
import type { Services } from './services';

export type Startup =
  | { status: 'ready'; services: Services }
  | { status: 'bad_content'; problems: ContentProblem[] }
  | { status: 'already_open' }
  | { status: 'no_storage' };

async function openLog(): Promise<EventLog | null> {
  try {
    return await openEventLog(await openEventStore());
  } catch (error) {
    console.error('The event log could not be opened.', error);
    return null;
  }
}

export async function startApp(): Promise<Startup> {
  const loaded = loadContent();
  if (!loaded.ok) return { status: 'bad_content', problems: loaded.problems };
  const { content } = loaded;
  if (!(await claimOnlyTab())) return { status: 'already_open' };

  const [log, speech] = await Promise.all([openLog(), createBrowserSpeech()]);
  if (!log) return { status: 'no_storage' };
  void requestPersistentStorage();

  // Settings that only some goals cannot use are kept. The start screen deals with those.
  const saved = overridesSchema.safeParse(loadOverrides() ?? {});
  if (!saved.success) saveOverrides({});

  return {
    status: 'ready',
    services: {
      content,
      log,
      speech,
      clock: browserClock,
      newId,
      randomSeed,
      appVersion: __APP_VERSION__,
      savedOverrides: saved.data ?? {},
      saveOverrides,
    },
  };
}
