import { useId, type ReactNode } from 'react';
import styles from './SettingsPanel.module.css';

interface FieldText {
  label: string;
  help: string;
  /** The default in words when the value differs from it, otherwise null. */
  changedFrom: string | null;
  error?: string | undefined;
}

/** The notes under a control. Their IDs tie them to it for screen readers. */
function useNotes({ help, changedFrom, error }: FieldText) {
  const id = useId();
  const ids = [`${id}-help`, changedFrom !== null && `${id}-changed`, error && `${id}-error`];
  return {
    describedBy: ids.filter(Boolean).join(' '),
    notes: (
      <>
        <p id={`${id}-help`} className="help">{help}</p>
        {changedFrom !== null && (
          <p id={`${id}-changed`} className={styles.changed}>Changed. The default is {changedFrom}.</p>
        )}
        {error && <p id={`${id}-error`} className={styles.error}>{error}</p>}
      </>
    ),
  };
}

export function NumberInput({ id, value, range, onChange, ...text }: FieldText & {
  id: string;
  value: string;
  range: { min: number; max: number; step: number };
  onChange: (value: string) => void;
}) {
  const { describedBy, notes } = useNotes(text);
  return (
    <div className={styles.field} data-invalid={!!text.error}>
      <label htmlFor={id}>{text.label}</label>
      <input
        id={id}
        type="number"
        className={styles.control}
        {...range}
        value={value}
        aria-describedby={describedBy}
        aria-invalid={text.error ? true : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {notes}
    </div>
  );
}

export function HintSelect({ id, value, onChange, ...text }: FieldText & {
  id: string;
  /** null means off. */
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const { describedBy, notes } = useNotes(text);
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{text.label}</label>
      <select
        id={id}
        className={styles.control}
        value={value ?? 'off'}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value === 'off' ? null : Number(event.target.value))}
      >
        {[1, 2, 3, 4, 5].map((count) => <option key={count} value={count}>{count}</option>)}
        <option value="off">Off</option>
      </select>
      {notes}
    </div>
  );
}

/** A named set of radio buttons or checkboxes. */
export function OptionGroup({ children, ...text }: FieldText & { children: ReactNode }) {
  const { describedBy, notes } = useNotes(text);
  return (
    <fieldset className={`${styles.field} ${styles.group}`} aria-describedby={describedBy} data-invalid={!!text.error}>
      <legend>{text.label}</legend>
      {children}
      {notes}
    </fieldset>
  );
}

export function RadioGroup<Value extends string | number | boolean | null>({ value, options, onChange, ...text }: FieldText & {
  value: Value;
  options: readonly { value: Value; title: string }[];
  onChange: (value: Value) => void;
}) {
  const name = useId();
  return (
    <OptionGroup {...text}>
      <div className={styles.radios}>
        {options.map((option) => (
          <label key={option.title} className="option">
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.title}
          </label>
        ))}
      </div>
    </OptionGroup>
  );
}
