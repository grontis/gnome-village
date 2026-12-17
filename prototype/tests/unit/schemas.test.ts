import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { logEventSchema } from '@/core/schema';
import { renderSchemas } from '../../scripts/render-schemas';

const folder = new URL('../../schemas/', import.meta.url);
const readSchema = (name: string) => readFileSync(new URL(name, folder), 'utf8').replaceAll('\r\n', '\n');

const trial = {
  event_id: '0b9f1d5c-6f0e-4f43-8f0a-3f1c7a5e2b11',
  event_type: 'trial',
  schema_version: 2,
  student_code: 'S-001',
  session_id: '5d2c9a70-1f3b-4c7e-9d55-0a4b8e6f7c22',
  session_type: 'play',
  seq: 1,
  timestamp: '2026-12-16T15:04:05.678Z',
  app_version: '0.1.0',
  config_version: 'cfg-1a2b3c',
  skill_id: 'letter-recognition-uppercase',
  item_id: 'B',
  presentation_index: 0,
  choices_shown: ['A', 'B', 'C'],
  response: 'B',
  correct: true,
  correct_position: 1,
  prompt_level: 0,
  retry_count: 0,
  replay_count: 0,
  response_ms: 1840,
  prompt_modality: 'audio',
  input_modality: 'touch',
};

describe('schemas/', () => {
  it('is up to date with src/core/schema.ts (if this fails, run "npm run schemas")', () => {
    const rendered = renderSchemas();
    expect(readdirSync(folder).sort()).toEqual(Object.keys(rendered).sort());
    for (const [name, content] of Object.entries(rendered)) {
      expect(readSchema(name), name).toBe(content);
    }
  });

  it('carries the rule against repeated letters into every list of letters', () => {
    const uniqueLists = (name: string) => readSchema(name).match(/"uniqueItems": true/g)?.length ?? 0;
    expect(uniqueLists('goal.schema.json')).toBe(2);
    expect(uniqueLists('resolved-config.schema.json')).toBe(2);
    expect(uniqueLists('log-event.schema.json')).toBe(2);
    expect(uniqueLists('overrides.schema.json')).toBe(1);
  });
});

describe('a log event', () => {
  it('is accepted when every field is valid', () => {
    expect(logEventSchema.safeParse(trial).success).toBe(true);
  });

  it.each([
    ['a missing field', { response: undefined }, 'response'],
    ['a student name instead of a code', { student_code: 'Sam' }, 'student_code'],
    ['a local time instead of UTC', { timestamp: '2026-12-16T08:04:05-07:00' }, 'timestamp'],
    ['an unknown kind of input', { input_modality: 'voice' }, 'input_modality'],
    ['an unknown event type', { event_type: 'guess' }, 'event_type'],
  ])('is rejected for %s', (_name, change, field) => {
    const result = logEventSchema.safeParse({ ...trial, ...change });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([field]);
  });

  it('is rejected when it has a field the format does not know', () => {
    const result = logEventSchema.safeParse({ ...trial, notes: 'free text' });
    expect(result.error?.issues.map((issue) => issue.code)).toEqual(['unrecognized_keys']);
  });
});
