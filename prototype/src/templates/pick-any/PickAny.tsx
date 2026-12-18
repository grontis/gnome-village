import { useEffect, useId, useRef, type ReactNode } from 'react';
import styles from '../pick-one/PickOne.module.css';

export interface PickAnyOption {
  id: string;
  /** Shown under the picture, and the button's name. */
  label: string;
  /** Decorative. */
  picture: ReactNode;
}

export interface PickAnyProps {
  prompt: string;
  options: readonly PickAnyOption[];
  /** Once set, the other options go and nothing more can be chosen. */
  chosen: string | null;
  /** Called for every click, even once something is chosen. */
  onChoose: (id: string, event: MouseEvent) => void;
  targetSize: 'standard' | 'large';
  reducedMotion: boolean;
}

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/** A choice with no wrong answer. It takes the place of "pick one", with buttons of the same size in the same spots. */
export function PickAny({ prompt, options, chosen, onChoose, targetSize, reducedMotion }: PickAnyProps) {
  const promptId = useId();
  const groupRef = useRef<HTMLDivElement>(null);

  // On the group and not on a button, so that a stray key press does not choose.
  useEffect(() => {
    groupRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className={cx(styles.root, targetSize === 'large' && styles.large, !reducedMotion && styles.motion)}>
      <div className={styles.message}>
        <p id={promptId} className={cx(styles.prompt, chosen !== null && styles.covered)}>{prompt}</p>
        <p className={styles.feedback} aria-live="polite">
          {options.find(({ id }) => id === chosen)?.label}
        </p>
      </div>
      <div ref={groupRef} className={styles.choices} role="group" aria-labelledby={promptId} tabIndex={-1}>
        {options.map(({ id, label, picture }) => (
          <button
            key={id}
            type="button"
            className={cx(
              styles.choice, styles.option, id === chosen && styles.neutral,
              chosen !== null && id !== chosen && styles.covered,
            )}
            aria-disabled={chosen === null ? undefined : true}
            onClick={(event) => onChoose(id, event.nativeEvent)}
          >
            <span className={styles.picture} aria-hidden="true">{picture}</span>
            {label}
          </button>
        ))}
      </div>
      {/* Keeps the buttons where they were with the replay button under them. */}
      <div className={styles.controls} />
    </div>
  );
}
