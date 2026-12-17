import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from '@/core';
import * as platform from '@/platform';
import { startApp } from './startup';
import { fakeSpeech, fakeStore } from './test-support';

vi.mock('@/platform', async (original) => ({
  ...(await original<typeof platform>()),
  openEventStore: vi.fn(),
  claimOnlyTab: vi.fn(),
  createBrowserSpeech: vi.fn(),
  requestPersistentStorage: vi.fn(),
  loadOverrides: vi.fn(),
  saveOverrides: vi.fn(),
}));
vi.mock('@/core', { spy: true });

beforeEach(() => {
  vi.mocked(core.parseContent).mockClear();
  vi.mocked(platform.openEventStore).mockReset().mockResolvedValue(fakeStore());
  vi.mocked(platform.claimOnlyTab).mockReset().mockResolvedValue(true);
  vi.mocked(platform.createBrowserSpeech).mockReset().mockResolvedValue(fakeSpeech());
  vi.mocked(platform.requestPersistentStorage).mockReset().mockResolvedValue(true);
  vi.mocked(platform.loadOverrides).mockReset().mockReturnValue(null);
  vi.mocked(platform.saveOverrides).mockReset().mockReturnValue(true);
});

async function savedOverridesAfter(saved: unknown) {
  vi.mocked(platform.loadOverrides).mockReturnValue(saved);
  const result = await startApp();
  if (result.status !== 'ready') throw new Error(result.status);
  return result.services.savedOverrides;
}

describe('startApp', () => {
  it('accepts the bundled content and asks for lasting storage once', async () => {
    expect((await startApp()).status).toBe('ready');
    expect(platform.requestPersistentStorage).toHaveBeenCalledTimes(1);
    expect(Object.keys(vi.mocked(core.parseContent).mock.calls[0]![0])).toContain('content/goals/g-001.json');
  });

  it.each([
    ['good', { light_after: 5 }],
    ['that some goals cannot use, because others may', { items: ['A', 'B'], light_after: 5 }],
  ])('keeps saved settings %s', async (_, saved) => {
    expect(await savedOverridesAfter(saved)).toEqual(saved);
    expect(platform.saveOverrides).not.toHaveBeenCalled();
  });

  it.each([
    ['of the wrong shape', { light_after: 99 }],
    ['that are not an object', 'nonsense'],
  ])('ignores and clears saved settings %s', async (_, saved) => {
    expect(await savedOverridesAfter(saved)).toEqual({});
    expect(platform.saveOverrides).toHaveBeenCalledWith({});
  });

  it('reports content problems without opening storage', async () => {
    const problems = [{ file: 'content/phrases.json', field: 'correct', message: 'Missing' }];
    vi.mocked(core.parseContent).mockReturnValueOnce({ ok: false, problems });
    expect(await startApp()).toEqual({ status: 'bad_content', problems });
    expect(platform.openEventStore).not.toHaveBeenCalled();
  });

  it('stops before it touches the log when another tab has the app open', async () => {
    vi.mocked(platform.claimOnlyTab).mockResolvedValue(false);
    expect(await startApp()).toEqual({ status: 'already_open' });
    expect(platform.openEventStore).not.toHaveBeenCalled();
  });

  it('reports storage that cannot be opened', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(platform.openEventStore).mockRejectedValue(new Error('blocked'));
    expect(await startApp()).toEqual({ status: 'no_storage' });
  });
});
