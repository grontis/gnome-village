import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Phrases, Skill } from '@/core';
import { createInputAdapter } from '@/input';
import type { InputAdapter, Intent } from '@/input';
import { browserClock } from '@/platform';
import type { SessionController } from './controller';
import { FinishedView } from './FinishedView';
import { PausedView } from './PausedView';
import { RunningView } from './RunningView';

export interface SessionScreenProps {
  controller: SessionController;
  skill: Skill;
  phrases: Phrases;
  /** Back to the start screen. Called after the session has ended. */
  onExit: () => void;
}

/** The running session, and its paused and finished states. */
export function SessionScreen({ controller, skill, phrases, onExit }: SessionScreenProps) {
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const { state, saveFailed, unsaved, savedLate } = snapshot;
  const { uses_switch, repeat_guard_ms } = state.config.input;

  const input = useMemo(
    () =>
      createInputAdapter({
        usesSwitch: uses_switch,
        repeatGuardMs: repeat_guard_ms,
        onIntent: (intent) => carryOut(controller, intent),
        now: browserClock.monotonicMs,
        choicesOpenSince: () => {
          const { state: latest, turn } = controller.getSnapshot();
          return turn ? turn.openSince : latest.selectable_since_ms;
        },
      }),
    [controller, uses_switch, repeat_guard_ms],
  );
  useListening(input);
  usePauseWhenHidden(controller);

  if (state.phase === 'ended') {
    return (
      <FinishedView
        completed={state.end_reason === 'completed'}
        finishedPhrase={phrases.finished}
        unsaved={saveFailed ? unsaved : null}
        onRetrySave={controller.retrySave}
        onExit={onExit}
      />
    );
  }
  if (state.paused) {
    return (
      <PausedView
        unsaved={saveFailed ? unsaved : null}
        savedLate={savedLate}
        onResume={controller.resume}
        onEnd={controller.end}
      />
    );
  }
  return <RunningView snapshot={snapshot} skill={skill} phrases={phrases} input={input} />;
}

function carryOut(controller: SessionController, intent: Intent): void {
  switch (intent.type) {
    case 'choose':
      return controller.choose(intent.index, intent.modality);
    case 'replay':
      return controller.replay();
    case 'next':
      return controller.next();
    case 'move':
      return controller.chooseMove(intent.move);
    case 'pause':
      return controller.pause();
  }
}

function useListening(input: InputAdapter): void {
  useEffect(() => input.listen(document), [input]);
}

/**
 * The student cannot answer while the tab is hidden or the device is locked. Without a pause that
 * time would count as time spent on the question.
 */
function usePauseWhenHidden(controller: SessionController): void {
  useEffect(() => {
    function handleChange() {
      if (document.visibilityState === 'hidden') controller.pause();
    }
    document.addEventListener('visibilitychange', handleChange);
    return () => document.removeEventListener('visibilitychange', handleChange);
  }, [controller]);
}
