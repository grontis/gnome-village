import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseContent } from '@/core';

const folder = fileURLToPath(new URL('../../../content/', import.meta.url));

const loaded = parseContent(
  Object.fromEntries(
    readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.json'))
      .map((path) => [`content/${path.replaceAll('\\', '/')}`, readFileSync(`${folder}${path}`, 'utf8')]),
  ),
);
if (!loaded.ok) throw new Error(JSON.stringify(loaded.problems));

/** The content the app was built with, so that the tests still pass when its words or letters are edited. */
export const { content } = loaded;
export const { phrases } = content;

/** Longer than any sample student has to wait before a tap counts as a new one. */
export const AFTER_REPEAT_GUARD_MS =
  50 + Math.max(...content.profiles.map(({ input }) => input?.repeat_guard_ms ?? content.defaults.input.repeat_guard_ms));
