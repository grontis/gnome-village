/** Turns the Zod definitions in src/core/schema.ts into JSON Schema files. */
import { z } from 'zod';
import * as schema from '../src/core/schema';

const FILES = {
  defaults: { title: 'Defaults', source: schema.defaultsSchema },
  goal: { title: 'Goal', source: schema.goalSchema },
  'log-event': { title: 'LogEvent', source: schema.logEventSchema },
  overrides: { title: 'Overrides', source: schema.overridesSchema },
  phrases: { title: 'Phrases', source: schema.phrasesSchema },
  profile: { title: 'Profile', source: schema.profileSchema },
  'resolved-config': { title: 'ResolvedConfig', source: schema.resolvedConfigSchema },
  skill: { title: 'Skill', source: schema.skillSchema },
} as const;

/** Its "no repeats" rule is a refinement, which Zod cannot turn into JSON Schema by itself. */
const uniqueItemList = schema.goalSchema.shape.items;

function render(name: string, title: string, source: z.ZodType): string {
  const { $schema, ...body } = z.toJSONSchema(source, {
    override: ({ zodSchema, jsonSchema }) => {
      if (zodSchema === uniqueItemList) jsonSchema.uniqueItems = true;
    },
  });
  const $id = `urn:gnome-village:${name}:v${schema.SCHEMA_VERSION}`;
  return `${JSON.stringify({ $schema, $id, title, ...body }, null, 2)}\n`;
}

/** File name to file content, for everything in schemas/. */
export function renderSchemas(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(FILES).map(([name, { title, source }]) => [`${name}.schema.json`, render(name, title, source)]),
  );
}
