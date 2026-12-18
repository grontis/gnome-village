/**
 * Every data shape that crosses a boundary: content files, the resolved
 * configuration and the event log. JSON Schema is generated from these
 * definitions (npm run schemas), and that output is the contract for the
 * future C# backend, so treat changes here as format changes.
 */
import { z } from 'zod';

// Zod compiles validators with eval by default, which a content security policy
// forbids. This has to run before the first schema is made.
z.config({ jitless: true });

/**
 * 1: the first format.
 * 2: a session's settings gained baseline.trials_per_item and play.show_letter, and prompt_modality
 *    gained "both".
 * 3: a session's settings gained play.choose_move.
 * upgrade.ts reads the older versions.
 */
export const SCHEMA_VERSION = 3;

// ---------------------------------------------------------------- settings

export const choiceCountSchema = z.union([z.literal(2), z.literal(3)], 'must be 2 or 3');
export const gameIdSchema = z.enum(['gnome-village', 'plain']);
/** A number of wrong answers, or null for "off". */
const hintAfterSchema = z.int().min(1).max(5).nullable();

/** Only the length. The baseline shares the probe's form_seed and number of choices. */
export const baselineSettingsSchema = z.strictObject({
  trials_per_item: z.int().min(1).max(10),
});
export const probeSettingsSchema = z.strictObject({
  trials_per_item: z.int().min(1).max(5),
  form_seed: z.int().min(0).max(0xffffffff),
});
export const masterySettingsSchema = z.strictObject({
  accuracy: z.number().min(0.5).max(1),
  consecutive_probes: z.int().min(1).max(5),
});
export const playSettingsSchema = z.strictObject({
  questions_per_session: z.int().min(4).max(30),
  hint_1_after: hintAfterSchema,
  hint_2_after: hintAfterSchema,
  light_after: z.int().min(1).max(10),
  /** Shows the letter as well as saying it. Play only: in a probe it would turn recognition into matching. */
  show_letter: z.boolean(),
  /** The student chooses the hero's moves. Otherwise they happen by themselves. Only for games that have moves. */
  choose_move: z.boolean(),
});
export const feedbackSettingsSchema = z.strictObject({
  advance: z.enum(['auto', 'tap']),
  pause_ms: z.int().min(500).max(5000),
});
export const inputSettingsSchema = z.strictObject({
  uses_switch: z.boolean(),
  repeat_guard_ms: z.int().min(0).max(2000),
});
export const displaySettingsSchema = z.strictObject({
  choices: choiceCountSchema,
  target_size: z.enum(['standard', 'large']),
  motion: z.enum(['full', 'reduced']),
});
export const audioSettingsSchema = z.strictObject({
  prompts: z.boolean(),
  feedback: z.boolean(),
  volume: z.number().min(0).max(1),
});

// ----------------------------------------------------------- content files

const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'must be lowercase letters, digits and hyphens');
const itemIdSchema = z.string().min(1).max(20).regex(/^[^|,"\s]+$/, 'must not contain spaces, commas, quotes or "|"');
const uniqueItems = z
  .array(itemIdSchema)
  .min(2)
  .max(26)
  .refine((items) => new Set(items).size === items.length, 'must not repeat an item');

export const studentCodeSchema = z.string().regex(/^S-\d{3}$/, 'must be "S-" and three digits');

/** content/defaults.json: a value for every setting that a goal or profile may leave out. */
export const defaultsSchema = z.strictObject({
  choices_shown: choiceCountSchema,
  baseline: baselineSettingsSchema,
  probe: probeSettingsSchema,
  mastery: masterySettingsSchema,
  play: playSettingsSchema,
  feedback: feedbackSettingsSchema,
  input: inputSettingsSchema,
  display: displaySettingsSchema,
  audio: audioSettingsSchema,
  game: gameIdSchema,
});

/** content/skills/<skill_id>.json */
export const skillSchema = z.strictObject({
  skill_id: idSchema,
  name: z.string().min(1),
  items: z
    .array(
      z.strictObject({
        item_id: itemIdSchema,
        /** What the choice button shows. */
        label: z.string().min(1).max(20),
        /** The whole spoken prompt, respelled if a voice misreads it. */
        spoken: z.string().min(1),
      }),
    )
    .min(2),
});

/** content/goals/<goal_id>.json */
export const goalSchema = z.strictObject({
  goal_id: idSchema,
  skill_id: idSchema,
  items: uniqueItems,
  /** Where wrong choices come from. null means the goal's own items. */
  distractor_pool: uniqueItems.nullable(),
  choices_shown: choiceCountSchema.optional(),
  baseline: baselineSettingsSchema.partial().optional(),
  probe: probeSettingsSchema.partial().optional(),
  mastery: masterySettingsSchema.partial().optional(),
  play: playSettingsSchema.partial().optional(),
});

/** content/profiles/<student_code>.json */
export const profileSchema = z.strictObject({
  student_code: studentCodeSchema,
  goal_ids: z.array(idSchema).min(1),
  input: inputSettingsSchema.partial().optional(),
  display: displaySettingsSchema.partial().optional(),
  audio: audioSettingsSchema.partial().optional(),
  feedback: feedbackSettingsSchema.partial().optional(),
  play: playSettingsSchema.partial().optional(),
  game: gameIdSchema.optional(),
});

/** content/phrases.json: what the game says and shows as feedback. */
export const phrasesSchema = z.strictObject({
  correct: z.string().min(1),
  try_again: z.string().min(1),
  /** Baseline and probe: the same words whether the answer was right or wrong. */
  neutral: z.string().min(1),
  /** Play, when the student has a move to choose. */
  choose_move: z.string().min(1),
  finished: z.string().min(1),
});

// ------------------------------------------------- settings panel overrides

/** What the settings panel saves. Every field is optional; an empty object changes nothing. */
export const overridesSchema = z.strictObject({
  items: uniqueItems.optional(),
  /** One control: sets both choices_shown and display.choices. */
  choices: choiceCountSchema.optional(),
  baseline_trials_per_item: baselineSettingsSchema.shape.trials_per_item.optional(),
  trials_per_item: probeSettingsSchema.shape.trials_per_item.optional(),
  questions_per_session: playSettingsSchema.shape.questions_per_session.optional(),
  hint_1_after: hintAfterSchema.optional(),
  hint_2_after: hintAfterSchema.optional(),
  light_after: playSettingsSchema.shape.light_after.optional(),
  show_letter: playSettingsSchema.shape.show_letter.optional(),
  choose_move: playSettingsSchema.shape.choose_move.optional(),
  pause_ms: feedbackSettingsSchema.shape.pause_ms.optional(),
  target_size: displaySettingsSchema.shape.target_size.optional(),
  game: gameIdSchema.optional(),
});

// --------------------------------------------------- resolved configuration

/** Everything a session needs, with nothing left to look up. Copied into session_started. */
export const resolvedConfigSchema = z.strictObject({
  goal_id: idSchema,
  skill_id: idSchema,
  items: uniqueItems,
  distractor_pool: uniqueItems,
  /** Choices in baseline and probe. */
  choices_shown: choiceCountSchema,
  baseline: baselineSettingsSchema,
  probe: probeSettingsSchema,
  mastery: masterySettingsSchema,
  play: playSettingsSchema,
  feedback: feedbackSettingsSchema,
  input: inputSettingsSchema,
  /** display.choices is the number of choices in play. */
  display: displaySettingsSchema,
  audio: audioSettingsSchema,
  game: gameIdSchema,
});

// --------------------------------------------------------------- event log

export const sessionTypeSchema = z.enum(['baseline', 'probe', 'play']);
export const modalitySchema = z.enum(['touch', 'mouse', 'keyboard', 'switch']);
export const voidReasonSchema = z.enum(['wrong_student', 'interrupted', 'helped', 'other']);
export const endReasonSchema = z.enum(['completed', 'stopped']);
export const promptLevelSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

const countSchema = z.int().min(0);
const eventBase = {
  event_id: z.uuid(),
  schema_version: z.literal(SCHEMA_VERSION),
  student_code: studentCodeSchema,
  session_id: z.uuid(),
  session_type: sessionTypeSchema,
  /** Order within the session, counting every event, from 0. */
  seq: countSchema,
  /** Device time, always UTC ("...Z"), so that it sorts as text. */
  timestamp: z.iso.datetime(),
  app_version: z.string().min(1),
  /** "cfg-<hash>", or "custom-<hash>" when the settings panel changed something. */
  config_version: z.string().regex(/^(cfg|custom)-[0-9a-z]+$/),
};

export const sessionStartedSchema = z.strictObject({
  ...eventBase,
  event_type: z.literal('session_started'),
  goal_id: idSchema,
  seed: z.int().min(0).max(0xffffffff),
  /** Minutes to add to UTC to get local time, e.g. -420 for Denver in winter. */
  utc_offset_minutes: z.int().min(-840).max(840),
  config: resolvedConfigSchema,
});
export const trialSchema = z.strictObject({
  ...eventBase,
  event_type: z.literal('trial'),
  skill_id: idSchema,
  item_id: itemIdSchema,
  presentation_index: countSchema,
  choices_shown: z.array(itemIdSchema).min(2).max(3),
  response: itemIdSchema,
  correct: z.boolean(),
  correct_position: countSchema,
  prompt_level: promptLevelSchema,
  retry_count: countSchema,
  replay_count: countSchema,
  response_ms: countSchema,
  /**
   * How the question reached the student. "both": the letter was shown and heard.
   * "none": a spoken prompt was due and could not be played.
   */
  prompt_modality: z.enum(['audio', 'visual', 'both', 'none']),
  input_modality: modalitySchema,
});
export const sessionPausedSchema = z.strictObject({ ...eventBase, event_type: z.literal('session_paused') });
export const sessionResumedSchema = z.strictObject({ ...eventBase, event_type: z.literal('session_resumed') });
export const sessionEndedSchema = z.strictObject({
  ...eventBase,
  event_type: z.literal('session_ended'),
  reason: endReasonSchema,
});
export const sessionVoidedSchema = z.strictObject({
  ...eventBase,
  event_type: z.literal('session_voided'),
  reason: voidReasonSchema,
});
export const logEventSchema = z.discriminatedUnion('event_type', [
  sessionStartedSchema,
  trialSchema,
  sessionPausedSchema,
  sessionResumedSchema,
  sessionEndedSchema,
  sessionVoidedSchema,
]);
