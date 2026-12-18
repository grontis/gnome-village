/** The settings form as plain data: what each control holds, and how it becomes overrides. */
import { checkOverrides, type ChoiceCount, type GameId, type Overrides, type ResolvedConfig } from '@/core';

export interface FormValues {
  items: readonly string[];
  /** null: play keeps the student's own number and probes keep the goal's. Only when those differ. */
  choices: ChoiceCount | null;
  baseline_trials_per_item: string;
  trials_per_item: string;
  questions_per_session: string;
  hint_1_after: number | null;
  hint_2_after: number | null;
  light_after: string;
  show_letter: boolean;
  choose_move: boolean;
  /** Shown to the teacher in seconds and saved in milliseconds. */
  pause_seconds: string;
  target_size: ResolvedConfig['display']['target_size'];
  game: GameId;
}

export type Field = keyof FormValues;
export type NumberField =
  'baseline_trials_per_item' | 'trials_per_item' | 'questions_per_session' | 'light_after' | 'pause_seconds';
export type FormErrors = Partial<Record<Field, string>>;

export const RANGES: Record<NumberField, { min: number; max: number; step: number }> = {
  baseline_trials_per_item: { min: 1, max: 10, step: 1 },
  trials_per_item: { min: 1, max: 5, step: 1 },
  questions_per_session: { min: 4, max: 30, step: 1 },
  light_after: { min: 1, max: 10, step: 1 },
  pause_seconds: { min: 0.5, max: 5, step: 0.5 },
};

export function toFormValues(base: ResolvedConfig, overrides: Overrides): FormValues {
  const sharedChoices = base.choices_shown === base.display.choices ? base.choices_shown : null;
  const { hint_1_after = base.play.hint_1_after, hint_2_after = base.play.hint_2_after } = overrides;
  return {
    items: overrides.items ?? base.items,
    choices: overrides.choices ?? sharedChoices,
    baseline_trials_per_item: String(overrides.baseline_trials_per_item ?? base.baseline.trials_per_item),
    trials_per_item: String(overrides.trials_per_item ?? base.probe.trials_per_item),
    questions_per_session: String(overrides.questions_per_session ?? base.play.questions_per_session),
    hint_1_after,
    hint_2_after,
    light_after: String(overrides.light_after ?? base.play.light_after),
    show_letter: overrides.show_letter ?? base.play.show_letter,
    choose_move: overrides.choose_move ?? base.play.choose_move,
    pause_seconds: String((overrides.pause_ms ?? base.feedback.pause_ms) / 1000),
    target_size: overrides.target_size ?? base.display.target_size,
    game: overrides.game ?? base.game,
  };
}

function isNumberField(field: Field): field is NumberField {
  return field in RANGES;
}

/** Letters are compared as a set, so the goal's own order counts as unchanged. */
export function isChanged(field: Field, values: FormValues, defaults: FormValues): boolean {
  if (field === 'items') {
    return values.items.length !== defaults.items.length
      || values.items.some((id) => !defaults.items.includes(id));
  }
  if (isNumberField(field)) return Number(values[field]) !== Number(defaults[field]);
  return values[field] !== defaults[field];
}

function checkNumber(field: NumberField, text: string): string | null {
  const { min, max } = RANGES[field];
  const value = Number(text);
  const wholeOnly = field !== 'pause_seconds';
  if (text.trim() === '' || !(value >= min && value <= max) || (wholeOnly && !Number.isInteger(value))) {
    return `Enter a ${wholeOnly ? 'whole number' : 'number'} from ${min} to ${max}.`;
  }
  return null;
}

const fieldOf = (key: string) => (key === 'pause_ms' ? 'pause_seconds' : key) as Field;

/**
 * Overrides apply to every student, so one that was not touched is kept even when
 * it equals this student's own default: it may still change something for another.
 */
function untouched(overrides: Overrides, values: FormValues, base: ResolvedConfig): Overrides {
  const before = toFormValues(base, overrides);
  return Object.fromEntries(
    Object.entries(overrides).filter(([key]) => !isChanged(fieldOf(key), values, before)),
  );
}

/** Turns the form into overrides, or says what is wrong with it. `saved` is what was in force before. */
export function parseForm(
  values: FormValues,
  base: ResolvedConfig,
  saved: Overrides,
): { ok: true; overrides: Overrides } | { ok: false; errors: FormErrors } {
  const errors: FormErrors = {};
  for (const field of Object.keys(RANGES) as NumberField[]) {
    const error = checkNumber(field, values[field]);
    if (error) errors[field] = error;
  }

  const defaults = toFormValues(base, {});
  const changed = (field: Field) => isChanged(field, values, defaults);
  const overrides: Overrides = {
    ...untouched(saved, values, base),
    ...(changed('items') && { items: [...values.items] }),
    ...(changed('choices') && values.choices && { choices: values.choices }),
    ...(changed('baseline_trials_per_item') && {
      baseline_trials_per_item: Number(values.baseline_trials_per_item),
    }),
    ...(changed('trials_per_item') && { trials_per_item: Number(values.trials_per_item) }),
    ...(changed('questions_per_session') && { questions_per_session: Number(values.questions_per_session) }),
    ...(changed('hint_1_after') && { hint_1_after: values.hint_1_after }),
    ...(changed('hint_2_after') && { hint_2_after: values.hint_2_after }),
    ...(changed('light_after') && { light_after: Number(values.light_after) }),
    ...(changed('show_letter') && { show_letter: values.show_letter }),
    ...(changed('choose_move') && { choose_move: values.choose_move }),
    ...(changed('pause_seconds') && { pause_ms: Math.round(Number(values.pause_seconds) * 1000) }),
    ...(changed('target_size') && { target_size: values.target_size }),
    ...(changed('game') && { game: values.game }),
  };

  // The number of letters and choices are the only settings that can clash.
  const { items, choices } = overrides;
  const clash = checkOverrides(base, { ...(items && { items }), ...(choices && { choices }) });
  if (clash) errors.items = clash;

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, overrides };
}
