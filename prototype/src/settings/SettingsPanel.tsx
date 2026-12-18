import { useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { ChoiceCount, Overrides, ResolvedConfig, Skill } from '@/core';
import { games } from '@/games';
import type { Speech } from '@/platform';
import { HintSelect, NumberInput, OptionGroup, RadioGroup } from './fields';
import {
  isChanged, parseForm, RANGES, toFormValues, type Field, type FormErrors, type FormValues, type NumberField,
} from './form';
import styles from './SettingsPanel.module.css';
import { VoiceCheck } from './VoiceCheck';

export interface SettingsPanelProps {
  skill: Skill;
  /** The configuration of the student and goal chosen on the start screen, without overrides. */
  base: ResolvedConfig;
  overrides: Overrides;
  speech: Speech;
  /** Receives every override to keep, not only this edit. Returns false if they could not be saved. */
  onSave: (overrides: Overrides) => boolean;
  onClose: () => void;
}

const TARGET_SIZES = [
  { value: 'standard', title: 'Standard' },
  { value: 'large', title: 'Large' },
] as const;

const PROMPTS = [
  { value: true, title: 'Show it and say it' },
  { value: false, title: 'Only say it' },
] as const;

const MOVES = [
  { value: true, title: 'The student chooses' },
  { value: false, title: 'They happen by themselves' },
] as const;

const GAMES = Object.values(games).map(({ id, title }) => ({ value: id, title }));

function choiceOptions(base: ResolvedConfig): { value: ChoiceCount | null; title: string }[] {
  const { choices_shown, display } = base;
  const own = { value: null, title: `${display.choices} in play, ${choices_shown} in baseline and probe` };
  return [
    ...(choices_shown === display.choices ? [] : [own]),
    { value: 2, title: '2' },
    { value: 3, title: '3' },
  ];
}

/** A value in the words that its control uses. */
function inWords(field: Field, values: FormValues, skill: Skill, base: ResolvedConfig): string {
  const titleOf = (options: readonly { value: unknown; title: string }[]) =>
    options.find(({ value }) => value === values[field])?.title ?? '';
  switch (field) {
    case 'items':
      return values.items.map((id) => skill.items.find((item) => item.item_id === id)?.label ?? id).join(', ');
    case 'choices':
      return titleOf(choiceOptions(base));
    case 'target_size':
      return titleOf(TARGET_SIZES);
    case 'show_letter':
      return titleOf(PROMPTS);
    case 'choose_move':
      return titleOf(MOVES);
    case 'game':
      return titleOf(GAMES);
    default:
      return String(values[field] ?? 'Off');
  }
}

export function SettingsPanel({ skill, base, overrides, speech, onSave, onClose }: SettingsPanelProps) {
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState(() => toFormValues(base, overrides));
  const [errors, setErrors] = useState<FormErrors>({});
  const [status, setStatus] = useState('');

  const defaults = toFormValues(base, {});
  const saved = toFormValues(base, overrides);
  const fields = Object.keys(values) as Field[];
  const unsaved = fields.some((field) => isChanged(field, values, saved));

  function set<F extends Field>(field: F, value: FormValues[F]) {
    setValues({ ...values, [field]: value });
    setErrors({ ...errors, [field]: undefined });
    setStatus('');
  }

  function toggleLetter(id: string) {
    const chosen = skill.items.map((item) => item.item_id)
      .filter((item) => (item === id) !== values.items.includes(item));
    set('items', chosen);
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const result = parseForm(values, base, overrides);
    if (!result.ok) {
      // The message has to be on the page before focus lands, to be read out with the field.
      flushSync(() => {
        setErrors(result.errors);
        setStatus('Not saved. Check the marked settings.');
      });
      form.current?.querySelector<HTMLElement>('[data-invalid="true"] :is(input, select)')?.focus();
      return;
    }
    setErrors({});
    setStatus(
      onSave(result.overrides)
        ? 'Saved. The changes apply to the next session.'
        : 'Not saved. The browser refused to store the settings, so nothing has changed.',
    );
  }

  function reset() {
    if (!onSave({})) {
      setStatus('Not reset. The browser refused to store the settings, so nothing has changed.');
      return;
    }
    setValues(defaults);
    setErrors({});
    setStatus('Every setting is back to its default. This applies to the next session.');
  }

  const textFor = (field: Field) => ({
    changedFrom: isChanged(field, values, defaults) ? inWords(field, defaults, skill, base) : null,
    error: errors[field],
  });

  const numberInput = (field: NumberField, label: string, help: string) => (
    <NumberInput
      id={field}
      label={label}
      help={`${help} From ${RANGES[field].min} to ${RANGES[field].max}.`}
      range={RANGES[field]}
      value={values[field]}
      onChange={(value) => set(field, value)}
      {...textFor(field)}
    />
  );

  /** What a number per letter adds up to, as in "That is 40 questions for 4 letters." */
  function totalFor(field: 'baseline_trials_per_item' | 'trials_per_item'): string {
    const total = values.items.length * Number(values[field]);
    return Number.isInteger(total) ? `That is ${total} questions for ${values.items.length} letters.` : '';
  }

  return (
    <div className="stack-large">
      <div className="stack">
        <h1 tabIndex={-1}>Settings</h1>
        <p>
          Try different values and see how the game feels. Changes apply to the next session, for every
          student and goal. Sessions run with changed settings are marked as custom.
        </p>
      </div>

      <form ref={form} className="stack-large" noValidate onSubmit={save}>
        <section className={`card stack ${styles.section}`} aria-labelledby="what-title">
          <h2 id="what-title">What to practice</h2>
          <OptionGroup
            label="Letters"
            help="These letters are asked about, and also used as the wrong choices."
            {...textFor('items')}
          >
            <div className={styles.letters}>
              {skill.items.map(({ item_id, label }) => (
                <label key={item_id} className={styles.letter}>
                  <input
                    type="checkbox"
                    checked={values.items.includes(item_id)}
                    onChange={() => toggleLetter(item_id)}
                  />
                  {label}
                </label>
              ))}
            </div>
          </OptionGroup>
          <RadioGroup
            label="Number of choices"
            help="How many letters to pick from. Fewer is easier, but guessing works more often."
            value={values.choices}
            options={choiceOptions(base)}
            onChange={(value) => set('choices', value)}
            {...textFor('choices')}
          />
        </section>

        <section className={`card stack ${styles.section}`} aria-labelledby="length-title">
          <h2 id="length-title">How long</h2>
          <div className={styles.pair}>
            {numberInput('questions_per_session', 'Questions in a play session', 'How many questions to ask.')}
          </div>
          <div className={styles.pair}>
            {numberInput('baseline_trials_per_item', 'Times to ask each letter in the baseline', totalFor('baseline_trials_per_item'))}
            {numberInput('trials_per_item', 'Times to ask each letter in a probe', totalFor('trials_per_item'))}
          </div>
        </section>

        <section className={`card stack ${styles.section}`} aria-labelledby="help-title">
          <h2 id="help-title">Help and lanterns in play</h2>
          <RadioGroup
            label="The letter to find"
            help="Showing it is easier, because the student can match shapes. Baseline and probe only say it."
            value={values.show_letter}
            options={PROMPTS}
            onChange={(value) => set('show_letter', value)}
            {...textFor('show_letter')}
          />
          <div className={styles.pair}>
            <HintSelect
              id="hint_1_after"
              label="Repeat the prompt after"
              help="Wrong answers on a question before the game says the prompt again."
              value={values.hint_1_after}
              onChange={(value) => set('hint_1_after', value)}
              {...textFor('hint_1_after')}
            />
            <HintSelect
              id="hint_2_after"
              label="Highlight the answer after"
              help="Wrong answers on a question before the right letter is highlighted."
              value={values.hint_2_after}
              onChange={(value) => set('hint_2_after', value)}
              {...textFor('hint_2_after')}
            />
          </div>
          {numberInput('light_after', 'Correct answers to light a lantern', 'Counted for each letter, right first time and without a hint.')}
        </section>

        <section className={`card stack ${styles.section}`} aria-labelledby="look-title">
          <h2 id="look-title">Look and pace</h2>
          {numberInput('pause_seconds', 'Seconds before the next question', 'How long the response to an answer stays on screen.')}
          <RadioGroup
            label="Size of the choices"
            help="How big the letter buttons are."
            value={values.target_size}
            options={TARGET_SIZES}
            onChange={(value) => set('target_size', value)}
            {...textFor('target_size')}
          />
          <RadioGroup
            label="Game"
            help="Used in play. Baseline and probe always use the plain game."
            value={values.game}
            options={GAMES}
            onChange={(value) => set('game', value)}
            {...textFor('game')}
          />
          <RadioGroup
            label="The gnome's moves"
            help="When the stars are full, in the gnome village only. Every move works equally well."
            value={values.choose_move}
            options={MOVES}
            onChange={(value) => set('choose_move', value)}
            {...textFor('choose_move')}
          />
        </section>

        <div className={styles.actions}>
          <div className="row">
            <button type="submit" className="button button-primary">Save</button>
            <button type="button" className="button" onClick={reset}>Reset to defaults</button>
            <button type="button" className="button" onClick={onClose}>Back to start</button>
          </div>
          <p role="status" className={styles.status}>
            {status || (unsaved ? 'You have changes that are not saved yet.' : '')}
          </p>
        </div>
      </form>

      <VoiceCheck skill={skill} speech={speech} volume={base.audio.volume} />
    </div>
  );
}
