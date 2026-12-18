import type { Modality } from '@/core';

/** What a student or teacher wants to do, whatever device they used. */
export type Intent =
  | { type: 'choose'; index: number; modality: Modality }
  | { type: 'replay' }
  | { type: 'next' }
  | { type: 'move'; move: string }
  | { type: 'pause' };

export interface InputAdapterOptions {
  /** From the profile: key input from this student is logged as "switch". */
  usesSwitch: boolean;
  /**
   * A second activation this soon after the last one is ignored, and so is a choice this soon after
   * the choices open. Pausing is exempt, so that a student who keeps tapping cannot block it.
   */
  repeatGuardMs: number;
  onIntent: (intent: Intent) => void;
  /** Milliseconds on a clock that never goes backward. */
  now: () => number;
  /** When the choices last opened, on the same clock. null while they are closed. */
  choicesOpenSince: () => number | null;
}

/**
 * The first three match PickOneBindings in the templates layer. They expect every activation, even
 * of a button that cannot be used yet: the session ignores those, but the repeat guard has to see them.
 */
export interface InputAdapter {
  onChoose: (index: number, event: MouseEvent) => void;
  onReplay: (event: MouseEvent) => void;
  onNext: (event: MouseEvent) => void;
  /** A move in the game. Opening the moves counts as opening the choices. */
  onMove: (move: string, event: MouseEvent) => void;
  onPause: (event: MouseEvent) => void;
  /** Starts listening for Escape, and stops held-down Enter or Space from repeating. Returns a stop function. */
  listen: (target: Document) => () => void;
}

export function createInputAdapter(options: InputAdapterOptions): InputAdapter {
  const { usesSwitch, repeatGuardMs, onIntent, now, choicesOpenSince } = options;
  let lastAttempt = -Infinity;

  /** An ignored attempt also restarts the wait, so that a burst of taps counts as one. */
  function activate(intent: Intent, openSince: number | null = null): void {
    const time = now();
    const tooSoon = time - Math.max(lastAttempt, openSince ?? -Infinity) < repeatGuardMs;
    lastAttempt = time;
    if (!tooSoon) onIntent(intent);
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !event.repeat) onIntent({ type: 'pause' });
    if (event.repeat && pressesButton(event)) event.preventDefault();
  }

  return {
    onChoose: (index, event) =>
      activate({ type: 'choose', index, modality: modalityOf(event, usesSwitch) }, choicesOpenSince()),
    onReplay: () => activate({ type: 'replay' }),
    onNext: () => activate({ type: 'next' }),
    onMove: (move) => activate({ type: 'move', move }, choicesOpenSince()),
    onPause: () => onIntent({ type: 'pause' }),
    listen(target) {
      target.addEventListener('keydown', handleKeydown);
      return () => target.removeEventListener('keydown', handleKeydown);
    },
  };
}

/**
 * Chrome sends every click as a PointerEvent. For Enter, Space, scripts and
 * assistive technology, pointerType is empty and detail is 0. Browsers that
 * send a plain MouseEvent have no pointerType, which leaves only detail.
 */
function modalityOf(event: MouseEvent, usesSwitch: boolean): Modality {
  const pointerType = 'pointerType' in event ? event.pointerType : undefined;
  if (pointerType === 'touch' || pointerType === 'pen') return 'touch';
  if (pointerType === 'mouse') return 'mouse';
  if (pointerType === '' || event.detail === 0) return usesSwitch ? 'switch' : 'keyboard';
  return 'mouse';
}

function pressesButton(event: KeyboardEvent): boolean {
  const isPressKey = event.key === 'Enter' || event.key === ' ';
  return isPressKey && event.target instanceof Element && event.target.closest('button') !== null;
}
