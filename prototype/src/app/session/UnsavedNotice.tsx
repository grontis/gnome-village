import type { LogEvent } from '@/core';
import { downloadCsv, trialsCsv } from '@/platform';
import styles from './SessionScreen.module.css';

interface UnsavedNoticeProps {
  unsaved: readonly LogEvent[];
  /** The teacher has already tried to save again on this screen. */
  triedAgain: boolean;
}

/** Tells the teacher that nothing is lost yet, and offers a copy of any answers at risk. */
export function UnsavedNotice({ unsaved, triedAgain }: UnsavedNoticeProps) {
  const hasAnswers = unsaved.some((event) => event.event_type === 'trial');
  return (
    <div className={styles.unsaved}>
      <p role="alert">
        <strong>{triedAgain ? 'Still not saved. ' : 'For the teacher: '}</strong>
        {hasAnswers
          ? 'The last answers are not saved yet. They are still held here, so keep this page open.'
          : 'This session could not be saved. No answers are lost. Keep this page open.'}
      </p>
      {hasAnswers && (
        <button
          type="button"
          className={styles.secondary}
          onClick={() => downloadCsv('unsaved-answers.csv', trialsCsv(unsaved))}
        >
          Download unsaved answers
        </button>
      )}
    </div>
  );
}
