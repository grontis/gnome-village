import { useState } from 'react';
import type { LogEvent } from '@/core';
import { FocusedHeading } from './FocusedHeading';
import styles from './SessionScreen.module.css';
import { UnsavedNotice } from './UnsavedNotice';

interface PausedViewProps {
  /** Events that could not be saved, or null when all is well. */
  unsaved: readonly LogEvent[] | null;
  /** A failed save caused this pause, and everything has been saved since. */
  savedLate: boolean;
  onResume: () => void;
  onEnd: () => void;
}

export function PausedView({ unsaved, savedLate, onResume, onEnd }: PausedViewProps) {
  const [confirming, setConfirming] = useState(false);
  const [triedAgain, setTriedAgain] = useState(false);

  function resume() {
    setConfirming(false);
    setTriedAgain(unsaved !== null);
    onResume();
  }

  return (
    <main className={styles.page}>
      <div className={styles.panel}>
        <FocusedHeading key={confirming ? 'confirm' : 'paused'}>
          {confirming ? 'End this session?' : 'Paused'}
        </FocusedHeading>
        {unsaved && <UnsavedNotice unsaved={unsaved} triedAgain={triedAgain} />}
        {savedLate && (
          <p role="status">
            For the teacher: saving took a second try, so the session paused. Everything is saved now.
          </p>
        )}
        {/* "End session" moves to the top when confirming, so that a double tap does not confirm it. */}
        {confirming ? (
          <div className={styles.actions}>
            <button type="button" className={styles.danger} onClick={onEnd}>
              End session
            </button>
            <button type="button" className={styles.primary} onClick={resume}>
              Keep playing
            </button>
          </div>
        ) : (
          <div className={styles.actions}>
            <button type="button" className={styles.primary} onClick={resume}>
              {unsaved ? 'Try again' : 'Resume'}
            </button>
            <button type="button" className={styles.secondary} onClick={() => setConfirming(true)}>
              End session
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
