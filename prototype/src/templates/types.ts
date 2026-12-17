import type { ChoiceCount } from '@/core';

/**
 * What "pick one" shows right now. It is built from the session state and holds
 * nothing that would give the answer away: in baseline and probe, feedback is
 * always "neutral" and hintIndex is always null.
 */
export interface PickOneView {
  /** Changes when a new question appears, and not on a retry. */
  questionKey: string;
  choices: readonly { itemId: string; label: string }[];
  /** False while the prompt plays and while feedback shows. */
  selectable: boolean;
  /** The prompt in writing: in play if the settings say so, and whenever prompt audio is off. */
  visualPrompt: string | null;
  /** Whether there is a spoken prompt to hear again. */
  canReplay: boolean;
  /** Level 2 hint: the choice to highlight. */
  hintIndex: number | null;
  feedback: { kind: 'neutral' | 'correct' | 'incorrect'; choiceIndex: number } | null;
}

/**
 * Supplied by the input layer. The template reports every click, even while nothing can be chosen,
 * and never interprets them.
 */
export interface PickOneBindings {
  onChoose: (index: number, event: MouseEvent) => void;
  onReplay: (event: MouseEvent) => void;
  onNext: (event: MouseEvent) => void;
}

export interface PickOneText {
  correct: string;
  tryAgain: string;
  neutral: string;
}

export interface PickOneProps {
  view: PickOneView;
  bindings: PickOneBindings;
  text: PickOneText;
  targetSize: 'standard' | 'large';
  reducedMotion: boolean;
  /** Shows a Next button. Used when feedback.advance is "tap" and the answer has been saved. */
  showNext: boolean;
}

export type { ChoiceCount };
