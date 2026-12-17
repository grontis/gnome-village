import {
  checkOverrides, resolveConfig,
  type Content, type Ctx, type Overrides, type ResolvedConfig, type SessionType, type Skill,
} from '@/core';
import type { Clock, Speech } from '@/platform';
import type { EventLog } from './event-log';
import type { SessionDeps } from './session/controller';

/** Everything the screens need from outside React. */
export interface Services {
  content: Content;
  log: EventLog;
  speech: Speech;
  clock: Clock;
  newId: () => string;
  randomSeed: () => number;
  appVersion: string;
  /** Settings-panel values saved earlier. Each is in range, but overridesProblem says whether a goal can use them. */
  savedOverrides: Overrides;
  /** Returns false if the browser refused to save. */
  saveOverrides: (overrides: Overrides) => boolean;
}

/** What the teacher has chosen on the start screen. */
export interface SessionChoice {
  student_code: string;
  goal_id: string;
  session_type: SessionType;
}

export function findSkill(content: Content, skillId: string): Skill | undefined {
  return content.skills.find((skill) => skill.skill_id === skillId);
}

export function resolveFor(
  { content, speech }: Pick<Services, 'content' | 'speech'>,
  { student_code, goal_id }: Pick<SessionChoice, 'student_code' | 'goal_id'>,
  overrides: Overrides,
): { config: ResolvedConfig; config_version: string } {
  return resolveConfig(content, { student_code, goal_id, overrides, speech_available: speech.available });
}

export function sessionDeps(services: Services, skill: Skill): SessionDeps {
  const { speech, log, clock, newId, appVersion, content } = services;
  return { speech, writer: log.writer, clock, newId, appVersion, skill, phrases: content.phrases };
}

export function coreCtx({ clock, newId, appVersion }: Services): Ctx {
  return { wallTime: clock.wallTime(), monotonicMs: clock.monotonicMs(), newId, appVersion };
}

/** The letters that the skill does not have, perhaps because its file has changed since they were chosen. */
export function missingLetters(skill: Skill | undefined, itemIds: readonly string[]): string[] {
  const known = new Set(skill?.items.map((item) => item.item_id));
  return itemIds.filter((id) => !known.has(id));
}

/** Why the changed settings cannot be used for this student and goal, in plain words, or null. */
export function overridesProblem(
  services: Pick<Services, 'content' | 'speech'>,
  choice: Pick<SessionChoice, 'student_code' | 'goal_id'>,
  overrides: Overrides,
): string | null {
  const { config } = resolveFor(services, choice, {});
  const missing = missingLetters(findSkill(services.content, config.skill_id), overrides.items ?? []);
  if (missing.length) {
    return `These letters are not in this goal's skill: ${missing.join(', ')}. Choose the letters again, or reset the settings.`;
  }
  return checkOverrides(config, overrides);
}
