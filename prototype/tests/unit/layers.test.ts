import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: fileURLToPath(new URL('../..', import.meta.url)) });

/** The rules that reject this code when it sits in the given file. */
async function rulesBroken(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  if (!result) throw new Error(`ESLint ignored ${filePath}`);
  const fatal = result.messages.find((message) => message.fatal);
  if (fatal) throw new Error(`${filePath} did not parse: ${fatal.message}`);
  return result.messages.map((message) => message.ruleId ?? 'unknown');
}

const IMPORT_RULE = '@typescript-eslint/no-restricted-imports';
const DYNAMIC_IMPORT_RULE = 'no-restricted-syntax';

const values = (path: string) => `import { thing } from '${path}';\nconsole.log(thing);\n`;
const types = (path: string) => `import type { Thing } from '${path}';\nexport type Copy = Thing;\n`;

// Loading the config takes a few seconds the first time.
beforeAll(async () => {
  await rulesBroken('src/app/warm-up.ts', 'export {};\n');
}, 60_000);

/** technical-spec.md, "Code structure": the "May import" table. */
const LAYERS = ['core', 'templates', 'games', 'input', 'platform', 'settings', 'app'] as const;
type Layer = (typeof LAYERS)[number];
const MAY_IMPORT: Record<Layer, { all: readonly Layer[]; typesOnly: readonly Layer[] }> = {
  core: { all: [], typesOnly: [] },
  templates: { all: ['core'], typesOnly: [] },
  games: { all: ['templates'], typesOnly: ['core'] },
  input: { all: [], typesOnly: ['core'] },
  platform: { all: [], typesOnly: ['core'] },
  settings: { all: LAYERS, typesOnly: [] },
  app: { all: LAYERS, typesOnly: [] },
};

const pairs = LAYERS.flatMap((from) =>
  LAYERS.filter((to) => to !== from).map((to) => ({
    from,
    to,
    valuesAllowed: MAY_IMPORT[from].all.includes(to),
    typesAllowed: MAY_IMPORT[from].all.includes(to) || MAY_IMPORT[from].typesOnly.includes(to),
  })),
);

describe('the "May import" table', () => {
  it.each(pairs)('$from importing $to: values $valuesAllowed, types $typesAllowed', async (pair) => {
    const file = `src/${pair.from}/example.ts`;
    const ok: string[] = [];
    const banned = [IMPORT_RULE];
    expect(await rulesBroken(file, values(`@/${pair.to}`))).toEqual(pair.valuesAllowed ? ok : banned);
    expect(await rulesBroken(file, types(`@/${pair.to}`))).toEqual(pair.typesAllowed ? ok : banned);
  });
});

describe('ways around the table', () => {
  it.each([
    ['a relative path', 'src/core/a.ts', values('../app/main')],
    ['a relative path from a subfolder', 'src/games/plain/a.ts', values('../../platform')],
    ['a path through src', 'src/core/a.ts', values('../../src/app/main')],
    ['a deep path', 'src/input/a.ts', values('@/platform/clock')],
    ['a side-effect import', 'src/core/a.ts', "import '@/app/main';\n"],
    ['export from', 'src/core/a.ts', "export { thing } from '@/platform';\n"],
    ['export star', 'src/core/a.ts', "export * from '@/platform';\n"],
    ['export of values where only types are allowed', 'src/games/a.ts', "export { step } from '@/core';\n"],
    ['a mix of types and values', 'src/games/a.ts', "export { step, type Signal } from '@/core';\n"],
  ])('reports %s', async (_name, file, code) => {
    expect(await rulesBroken(file, code)).toContain(IMPORT_RULE);
  });

  it.each([
    ['another layer', 'src/core/a.ts', "export const load = () => import('@/platform');\n"],
    ['a relative path', 'src/templates/a.ts', "export const load = () => import('../games/plain');\n"],
    ['a layer that gives types only', 'src/games/a.ts', "export const load = () => import('@/core');\n"],
    ['a package the core may not use', 'src/core/a.ts', "export const load = () => import('react');\n"],
    ['a path that cannot be checked', 'src/core/a.ts', 'export const load = (p: string) => import(p);\n'],
  ])('reports import() of %s', async (_name, file, code) => {
    expect(await rulesBroken(file, code)).toEqual([DYNAMIC_IMPORT_RULE]);
  });

  it.each([
    ['a file in the same layer', 'src/core/a.ts', values('./random')],
    ['a file named like a layer', 'src/platform/a.ts', values('./input')],
    ['a parent folder in the same layer', 'src/games/plain/a.ts', values('../types')],
    ['export type from a types-only layer', 'src/games/a.ts', "export type { Signal } from '@/core';\n"],
    ['import() in the same layer', 'src/games/a.ts', "export const load = () => import('./plain');\n"],
    ['import() of an allowed layer', 'src/templates/a.ts', "export const load = () => import('@/core');\n"],
    ['anything in a test file', 'src/core/a.test.ts', values('@/platform')],
  ])('allows %s', async (_name, file, code) => {
    expect(await rulesBroken(file, code)).toEqual([]);
  });
});

describe('a pure core', () => {
  it.each([
    ['Math.random()', 'no-restricted-properties'],
    ['Date.now()', 'no-restricted-globals'],
    ['new Date()', 'no-restricted-globals'],
    ['setTimeout(() => {}, 0)', 'no-restricted-globals'],
    ['performance.now()', 'no-restricted-globals'],
    ['crypto.randomUUID()', 'no-restricted-globals'],
    ['localStorage.length', 'no-restricted-globals'],
    ['document.title', 'no-restricted-globals'],
  ])('rejects %s', async (expression, rule) => {
    const code = `export const value = ${expression};\n`;
    expect(await rulesBroken('src/core/a.ts', code)).toEqual([rule]);
    expect(await rulesBroken('src/platform/a.ts', code)).toEqual([]);
  });

  it.each(['react', 'react-dom/client', 'idb', 'node:fs'])('rejects the package %s', async (name) => {
    expect(await rulesBroken('src/core/a.ts', values(name))).toEqual([IMPORT_RULE]);
  });

  it('allows zod', async () => {
    expect(await rulesBroken('src/core/a.ts', values('zod'))).toEqual([]);
  });
});
