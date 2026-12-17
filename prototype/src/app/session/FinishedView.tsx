import { useState } from 'react';
import type { LogEvent } from '@/core';
import { Asset } from '@/games';
import { FocusedHeading } from './FocusedHeading';
import styles from './SessionScreen.module.css';
import { assetUrl } from './theme';
import { UnsavedNotice } from './UnsavedNotice';

interface FinishedViewProps {
  completed: boolean;
  finishedPhrase: string;
  /** Events that could not be saved, or null when all is well. */
  unsaved: readonly LogEvent[] | null;
  onRetrySave: () => void;
  onExit: () => void;
}

/** The same for every score. */
export function FinishedView({ completed, finishedPhrase, unsaved, onRetrySave, onExit }: FinishedViewProps) {
  const [triedAgain, setTriedAgain] = useState(false);

  function retrySave() {
    setTriedAgain(true);
    onRetrySave();
  }

  return (
    <main className={styles.page}>
      <div className={styles.panel}>
        <Garland />
        {/* Gives way to the message about saving, which needs the room on a small screen. */}
        {!unsaved && (
          <Asset name={completed ? 'gnome.happy' : 'gnome.resting'} assetUrl={assetUrl} className={styles.gnome} />
        )}
        {/* The key returns focus to the heading when saving works and its button goes away. */}
        <FocusedHeading key={unsaved ? 'unsaved' : 'saved'}>
          {completed ? finishedPhrase : 'Thank you for playing.'}
        </FocusedHeading>
        {!completed && <p>That is enough for now.</p>}
        {triedAgain && !unsaved && <p role="status">Everything is saved now.</p>}
        {unsaved && <UnsavedNotice unsaved={unsaved} triedAgain={triedAgain} />}
        <div className={styles.actions}>
          {unsaved && (
            <button type="button" className={styles.primary} onClick={retrySave}>
              Try saving again
            </button>
          )}
          <button type="button" className={unsaved ? styles.secondary : styles.primary} onClick={onExit}>
            Back to start
          </button>
        </div>
      </div>
    </main>
  );
}

/** A string of paper lights. Always the same, so it says nothing about the score. */
function Garland() {
  return (
    <svg className={styles.garland} viewBox="0 0 320 90" aria-hidden="true">
      <path d="M8 14 Q160 66 312 14" fill="none" stroke="var(--line)" strokeWidth="3" strokeLinecap="round" />
      {LIGHTS.map(({ x, y }) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <circle r="24" cy="20" fill="var(--amber-tint)" />
          <path d="M-8 4h16l4 14-6 16h-12l-6-16z" fill="var(--amber)" stroke="var(--amber-deep)" strokeWidth="2" />
          <path d="M-6 4v-5h12v5" fill="none" stroke="var(--amber-deep)" strokeWidth="2" />
        </g>
      ))}
    </svg>
  );
}

const LIGHTS = [
  { x: 48, y: 27 },
  { x: 104, y: 37 },
  { x: 160, y: 41 },
  { x: 216, y: 37 },
  { x: 272, y: 27 },
];
