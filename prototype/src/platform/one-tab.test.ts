import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { claimOnlyTab } from './one-tab';

/** Grants a lock to one holder at a time, in order, like the browser. Each holder is a tab. */
function fakeLocks() {
  let free = Promise.resolve();
  const closeTab: (() => void)[] = [];
  const request = (_name: string, { signal }: { signal: AbortSignal }, hold: () => Promise<never>) => {
    const turn = free.then(() => {
      if (signal.aborted) return;
      free = new Promise((resolve) => closeTab.push(resolve));
      return hold();
    });
    const givenUp = new Promise<never>((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason as Error)));
    return Promise.race([turn, givenUp]);
  };
  return { request, closeTab };
}

beforeEach(() => {
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms / 100);
    return controller.signal;
  });
});
afterEach(() => vi.unstubAllGlobals());

it('gives the app to the first tab only, until that tab closes', async () => {
  const locks = fakeLocks();
  vi.stubGlobal('navigator', { locks });
  expect(await claimOnlyTab()).toBe(true);
  expect(await claimOnlyTab()).toBe(false);
  locks.closeTab[0]?.();
  expect(await claimOnlyTab()).toBe(true);
});

it('waits a moment for a page that is closing, as on a reload', async () => {
  const locks = fakeLocks();
  vi.stubGlobal('navigator', { locks });
  await claimOnlyTab();
  const reloaded = claimOnlyTab();
  locks.closeTab[0]?.();
  expect(await reloaded).toBe(true);
});

it('lets the app start where the browser has no locks', async () => {
  vi.stubGlobal('navigator', {});
  expect(await claimOnlyTab()).toBe(true);
});
