// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadOverrides, saveOverrides } from './overrides-store';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('settings overrides', () => {
  it('come back as they were saved', () => {
    expect(saveOverrides({ choices: 2, hint_1_after: null })).toBe(true);
    expect(loadOverrides()).toEqual({ choices: 2, hint_1_after: null });
  });

  it('are null when nothing was saved', () => {
    expect(loadOverrides()).toBeNull();
  });

  it('are null when what was saved is damaged', () => {
    saveOverrides({ choices: 2 });
    localStorage.setItem(localStorage.key(0)!, '{"choices":');
    expect(loadOverrides()).toBeNull();
  });

  it('survive a browser that refuses storage', () => {
    const refuse = () => {
      throw new DOMException('no', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    expect(saveOverrides({ choices: 2 })).toBe(false);
    expect(loadOverrides()).toBeNull();
  });
});
