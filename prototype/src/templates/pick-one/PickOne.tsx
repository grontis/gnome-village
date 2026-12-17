import { useEffect, useId, useRef } from 'react';
import type { PickOneProps, PickOneText, PickOneView } from '../types';
import { AgainIcon, CheckIcon, NextIcon, SpeakerIcon, StarIcon } from './icons';
import styles from './PickOne.module.css';

type FeedbackKind = NonNullable<PickOneView['feedback']>['kind'];
type Mark = FeedbackKind | 'hint' | null;

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

export function PickOne({ view, bindings, text, targetSize, reducedMotion, showNext }: PickOneProps) {
  const { questionKey, choices, selectable, visualPrompt, feedback } = view;
  const promptId = useId();
  const hintId = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const hadNext = useRef(false);

  useEffect(() => {
    groupRef.current?.focus({ preventScroll: true });
  }, [questionKey]);

  useEffect(() => {
    if (showNext) nextRef.current?.focus({ preventScroll: true });
    // Next was holding the focus and has gone. Without this a retry would start with none.
    else if (hadNext.current) groupRef.current?.focus({ preventScroll: true });
    hadNext.current = showNext;
  }, [showNext]);

  return (
    <div className={cx(styles.root, targetSize === 'large' && styles.large, !reducedMotion && styles.motion)}>
      <div className={styles.message}>
        {visualPrompt !== null && (
          <p id={promptId} className={cx(styles.prompt, feedback && styles.covered)}>
            {visualPrompt}
          </p>
        )}
        <p className={styles.feedback} aria-live="polite">
          {feedback && feedbackText(feedback.kind, text)}
        </p>
      </div>

      <div
        ref={groupRef}
        className={styles.choices}
        role="group"
        aria-label="Choices"
        aria-describedby={visualPrompt === null ? undefined : promptId}
        tabIndex={-1}
      >
        {choices.map((choice, index) => {
          const mark = markOf(view, index);
          return (
            <button
              key={choice.itemId}
              type="button"
              className={cx(styles.choice, mark && styles[mark])}
              aria-label={`Choice ${index + 1}`}
              aria-describedby={mark === 'hint' ? hintId : undefined}
              aria-disabled={selectable ? undefined : true}
              onClick={(event) => bindings.onChoose(index, event.nativeEvent)}
            >
              <span className={styles.letter} aria-hidden="true">
                {choice.label}
              </span>
              <Badge mark={mark} />
            </button>
          );
        })}
      </div>
      {view.hintIndex !== null && (
        <span id={hintId} hidden>
          Hint
        </span>
      )}

      <div className={styles.controls}>
        {visualPrompt === null && (
          <button
            type="button"
            className={cx(styles.control, styles.replay)}
            aria-disabled={selectable ? undefined : true}
            onClick={(event) => bindings.onReplay(event.nativeEvent)}
          >
            <SpeakerIcon className={styles.controlIcon} />
            Hear it again
          </button>
        )}
        {showNext && (
          <button
            ref={nextRef}
            type="button"
            className={cx(styles.control, styles.next)}
            onClick={(event) => bindings.onNext(event.nativeEvent)}
          >
            Next
            <NextIcon className={styles.controlIcon} />
          </button>
        )}
      </div>
    </div>
  );
}

function feedbackText(kind: FeedbackKind, text: PickOneText): string {
  if (kind === 'correct') return text.correct;
  return kind === 'incorrect' ? text.tryAgain : text.neutral;
}

function markOf({ feedback, hintIndex }: PickOneView, index: number): Mark {
  if (feedback?.choiceIndex === index) return feedback.kind;
  return hintIndex === index ? 'hint' : null;
}

function Badge({ mark }: { mark: Mark }) {
  if (mark === null || mark === 'neutral') return null;
  return (
    <span className={styles.badge}>
      {mark === 'correct' && <CheckIcon />}
      {mark === 'incorrect' && <AgainIcon />}
      {mark === 'hint' && <StarIcon />}
    </span>
  );
}
