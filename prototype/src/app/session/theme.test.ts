import { describe, expect, it } from 'vitest';
import { loadTheme } from './theme';

describe('loadTheme', () => {
  it('gives null for a name or a theme that does not exist', () => {
    expect(loadTheme('gnome-village')('no.such.asset')).toBeNull();
    expect(loadTheme('gnome-village')('toString')).toBeNull();
    expect(loadTheme('no-such-theme')('lantern.lit')).toBeNull();
  });

  it('finds the file for a name in the manifest', () => {
    expect(loadTheme('gnome-village')('lantern.lit')).toMatch(/^data:image|\.(svg|png|webp)/);
  });
});
