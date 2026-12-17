import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ASSET_NAMES } from '@/games/gnome-village/assets';

const THEMES = fileURLToPath(new URL('../../themes', import.meta.url));
const LEDGER = 'LICENSES.md';
const MANIFEST = 'manifest.json';

const allFiles = readdirSync(THEMES, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(THEMES, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
const artFiles = allFiles.filter((path) => path !== LEDGER && !path.endsWith(`/${MANIFEST}`));

/** The table's rows as [file or package, source, licence]. */
const ledger = readFileSync(join(THEMES, LEDGER), 'utf8')
  .split(/\r?\n/)
  .filter((line) => line.startsWith('|'))
  .slice(2)
  .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim().replaceAll('`', '')));
const ledgerFiles = ledger.map(([name = '']) => name).filter((name) => !name.startsWith('npm '));

interface Manifest {
  assets: Record<string, string>;
}
const readManifest = (theme: string) =>
  JSON.parse(readFileSync(join(THEMES, theme, MANIFEST), 'utf8')) as Manifest;
const themes = readdirSync(THEMES, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

describe('licence ledger', () => {
  it('lists every art file', () => {
    expect(artFiles.length).toBeGreaterThan(0);
    expect(artFiles.filter((path) => !ledgerFiles.includes(path))).toEqual([]);
  });

  it('lists no file that does not exist', () => {
    expect(ledgerFiles.filter((path) => !artFiles.includes(path))).toEqual([]);
  });

  it('gives a source and a licence for every entry, including the font', () => {
    for (const row of ledger) {
      expect(row).toHaveLength(3);
      expect(row.every((cell) => cell !== '')).toBe(true);
    }
    expect(ledger.find(([name]) => name === 'npm @fontsource/andika')?.[2]).toContain('1.1');
  });
});

describe.each(themes)('theme %s', (theme) => {
  it('has a manifest that points only to files that exist', () => {
    const manifest = readManifest(theme);
    const missing = Object.values(manifest.assets).filter((file) => !existsSync(join(THEMES, theme, file)));
    expect(missing).toEqual([]);
  });
});

it('the gnome village theme has every asset the game asks for', () => {
  const { assets } = readManifest('gnome-village');
  expect(ASSET_NAMES.filter((name) => !(name in assets))).toEqual([]);
});
