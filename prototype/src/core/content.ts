import type { z } from 'zod';
import { hasEnoughDistractors } from './questions';
import { defaultsSchema, goalSchema, phrasesSchema, profileSchema, skillSchema } from './schema';
import type { Content, ContentProblem, Defaults, Goal, Profile, Skill } from './types';

type Files = Readonly<Record<string, string>>;
type Report = (file: string, field: string, message: string) => void;

interface Entry<T> {
  file: string;
  value: T;
}

interface Folder<T> {
  /** Files that passed their own checks. */
  entries: Entry<T>[];
  /** Every ID a file here stands for, so that a broken file is not also reported as missing. */
  knownIds: Set<string>;
}

const IN_FOLDER = /(?:^|\/)(skills|goals|profiles)\/([^/]+)\.json$/;
const SINGLE = /(?:^|\/)(defaults|phrases)\.json$/;

/**
 * Parses and cross-checks every content file.
 * @param files file path (e.g. "content/goals/g-001.json") to raw JSON text
 */
export function parseContent(
  files: Readonly<Record<string, string>>,
): { ok: true; content: Content } | { ok: false; problems: ContentProblem[] } {
  const problems: ContentProblem[] = [];
  const report: Report = (file, field, message) => problems.push({ file, field, message });

  reportUnknownFiles(files, report);
  const defaults = readSingle(files, 'defaults', defaultsSchema, report);
  const phrases = readSingle(files, 'phrases', phrasesSchema, report);
  const skills = readFolder(files, 'skills', skillSchema, (skill) => ['skill_id', skill.skill_id], report);
  const goals = readFolder(files, 'goals', goalSchema, (goal) => ['goal_id', goal.goal_id], report);
  const profiles = readFolder(
    files, 'profiles', profileSchema, (profile) => ['student_code', profile.student_code], report,
  );

  if (goals.knownIds.size === 0) report('content/goals', '', 'There are no goals. Add at least one.');
  if (profiles.knownIds.size === 0) {
    report('content/profiles', '', 'There are no student profiles. Add at least one.');
  }
  for (const skill of skills.entries) checkSkill(skill, report);
  for (const goal of goals.entries) checkGoal(goal, skills, defaults, report);
  for (const profile of profiles.entries) checkProfile(profile, goals, defaults, report);

  if (problems.length > 0 || !defaults || !phrases) return { ok: false, problems };
  return {
    ok: true,
    content: {
      defaults,
      phrases,
      skills: skills.entries.map((entry) => entry.value),
      goals: goals.entries.map((entry) => entry.value),
      profiles: profiles.entries.map((entry) => entry.value),
    },
  };
}

// ----------------------------------------------------------- reading files

function reportUnknownFiles(files: Files, report: Report): void {
  for (const file of Object.keys(files)) {
    if (!IN_FOLDER.test(file) && !SINGLE.test(file)) {
      report(file, '', 'The app does not know this file. Check its name and folder.');
    }
  }
}

function readSingle<T>(
  files: Files,
  name: 'defaults' | 'phrases',
  schema: z.ZodType<T>,
  report: Report,
): T | null {
  for (const [file, text] of Object.entries(files)) {
    if (!IN_FOLDER.test(file) && SINGLE.exec(file)?.[1] === name) {
      return readFile(file, text, schema, report);
    }
  }
  report(`content/${name}.json`, '', 'This file is missing.');
  return null;
}

function readFolder<T>(
  files: Files,
  folder: 'skills' | 'goals' | 'profiles',
  schema: z.ZodType<T>,
  idOf: (value: T) => [field: string, id: string],
  report: Report,
): Folder<T> {
  const entries: Entry<T>[] = [];
  const knownIds = new Set<string>();
  for (const [file, text] of Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [, fileFolder, name] = IN_FOLDER.exec(file) ?? [];
    if (fileFolder !== folder || name === undefined) continue;
    knownIds.add(name);
    const value = readFile(file, text, schema, report);
    if (value === null) continue;
    const [field, id] = idOf(value);
    knownIds.add(id);
    if (id !== name) report(file, field, `"${id}" does not match the file name "${name}.json".`);
    entries.push({ file, value });
  }
  return { entries, knownIds };
}

function readFile<T>(file: string, text: string, schema: z.ZodType<T>, report: Report): T | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    report(file, '', `This is not valid JSON. ${error instanceof Error ? error.message : ''}`.trim());
    return null;
  }
  const result = schema.safeParse(json);
  if (result.success) return result.data;
  for (const issue of result.error.issues) {
    const path = issue.path.map(String);
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        report(file, [...path, key].join('.'), 'This field is not known here. Check its spelling.');
      }
    } else {
      report(file, path.join('.'), issue.message);
    }
  }
  return null;
}

// ------------------------------------------------------ checks across files

function checkSkill({ file, value: skill }: Entry<Skill>, report: Report): void {
  const seen = new Set<string>();
  skill.items.forEach(({ item_id }, index) => {
    if (seen.has(item_id)) report(file, `items.${index}.item_id`, `"${item_id}" is in this skill twice.`);
    seen.add(item_id);
  });
}

function checkGoal(
  { file, value: goal }: Entry<Goal>,
  skills: Folder<Skill>,
  defaults: Defaults | null,
  report: Report,
): void {
  if (!skills.knownIds.has(goal.skill_id)) {
    report(file, 'skill_id', `There is no skill "${goal.skill_id}".`);
  }
  const skill = skills.entries.find((entry) => entry.value.skill_id === goal.skill_id)?.value;
  if (skill) {
    const inSkill = new Set(skill.items.map((item) => item.item_id));
    const checkItems = (field: string, items: readonly string[]) =>
      items.forEach((item, index) => {
        if (!inSkill.has(item)) {
          report(file, `${field}.${index}`, `"${item}" is not in the skill "${goal.skill_id}".`);
        }
      });
    checkItems('items', goal.items);
    checkItems('distractor_pool', goal.distractor_pool ?? []);
  }

  const choices = goal.choices_shown ?? defaults?.choices_shown;
  if (choices !== undefined && !canShow(goal, choices)) {
    const field = goal.distractor_pool ? 'distractor_pool' : 'items';
    report(file, field, `There are too few letters for ${choices} choices in baseline and probe.`);
  }
}

function checkProfile(
  { file, value: profile }: Entry<Profile>,
  goals: Folder<Goal>,
  defaults: Defaults | null,
  report: Report,
): void {
  const choices = profile.display?.choices ?? defaults?.display.choices;
  profile.goal_ids.forEach((goalId, index) => {
    if (!goals.knownIds.has(goalId)) report(file, `goal_ids.${index}`, `There is no goal "${goalId}".`);
    const goal = goals.entries.find((entry) => entry.value.goal_id === goalId)?.value;
    if (goal && choices !== undefined && !canShow(goal, choices)) {
      report(file, 'display.choices', `Goal "${goalId}" has too few letters for ${choices} choices in play.`);
    }
  });
}

function canShow(goal: Goal, choices: number): boolean {
  return hasEnoughDistractors(goal.items, goal.distractor_pool ?? goal.items, choices);
}
