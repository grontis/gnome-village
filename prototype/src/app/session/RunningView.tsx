import type { Phrases, SessionState, Skill } from '@/core';
import { games } from '@/games';
import type { LanternState } from '@/games';
import type { InputAdapter } from '@/input';
import { pickOneView } from '@/templates';
import type { SessionSnapshot } from './controller';
import styles from './SessionScreen.module.css';
import { assetUrl } from './theme';
import { useReducedMotion } from './useReducedMotion';

interface RunningViewProps {
  snapshot: SessionSnapshot;
  skill: Skill;
  phrases: Phrases;
  input: InputAdapter;
}

export function RunningView({ snapshot, skill, phrases, input }: RunningViewProps) {
  const { state, lastSignal, speechFailed, waitingForNext, turn } = snapshot;
  const { config } = state;
  const deviceReducesMotion = useReducedMotion();
  const { Component } = games[state.session_type === 'play' ? config.game : 'plain'];

  return (
    <main className={styles.running}>
      <h1 className="visually-hidden">Gnome Village</h1>
      <div className={styles.game}>
        <Component
          activity={{
            view: pickOneView(state, skill),
            bindings: input,
            text: { correct: phrases.correct, tryAgain: phrases.try_again, neutral: phrases.neutral },
            targetSize: config.display.target_size,
            reducedMotion: deviceReducesMotion || config.display.motion === 'reduced',
            showNext: waitingForNext,
          }}
          lanterns={lanternsOf(state, skill)}
          done={state.questions_done}
          total={state.questions.length}
          turn={turn && {
            open: turn.openSince !== null,
            made: turn.made,
            prompt: phrases.choose_move,
            onMove: input.onMove,
          }}
          lastSignal={lastSignal}
          assetUrl={assetUrl}
        />
      </div>
      <div className={styles.bar}>
        <p className={styles.notice} role="status">
          {speechFailed && 'The prompt could not be played. Check the sound, then choose Hear it again.'}
        </p>
        <button type="button" className={styles.secondary} onClick={(event) => input.onPause(event.nativeEvent)}>
          Pause
        </button>
      </div>
    </main>
  );
}

function lanternsOf({ config, progress }: SessionState, skill: Skill): LanternState[] {
  return config.items.map((itemId) => {
    const lit = progress.lit.includes(itemId);
    const earned = (progress.counts[itemId] ?? 0) / config.play.light_after;
    return {
      itemId,
      label: skill.items.find((item) => item.item_id === itemId)?.label ?? itemId,
      lit,
      progress: lit ? 1 : Math.min(earned, 1),
    };
  });
}
