import type { ComponentType } from 'react';
import type { GameId, Signal } from '@/core';
import type { PickOneProps } from '@/templates';

/** One per item in the goal, in the goal's order. */
export interface LanternState {
  itemId: string;
  label: string;
  lit: boolean;
  /** 0 to 1: how close this letter is to being lit. 1 when lit. */
  progress: number;
}

/** A move in the game that the student chooses, between a right answer and the next question. */
export interface TurnProps {
  /** Whether a move can be chosen now. False while the answer before it is acknowledged, and once one is made. */
  open: boolean;
  /** The move that was chosen, while it plays out. */
  made: string | null;
  /** The words that ask for a move. They are also spoken. */
  prompt: string;
  /** Any name the game likes. It comes back as `made`. */
  onMove: (move: string, event: MouseEvent) => void;
}

export interface GameProps {
  /** Passed straight to the activity template. */
  activity: PickOneProps;
  lanterns: readonly LanternState[];
  /** Questions finished in this session. */
  done: number;
  total: number;
  /** null when no move is due, or when moves happen by themselves. */
  turn: TurnProps | null;
  /**
   * The latest signal from the core, for one-off reactions such as a lantern
   * flaring. `id` goes up each time. Anything that must survive a reload comes
   * from the props above instead.
   */
  lastSignal: { id: number; signal: Signal } | null;
  /** Looks up theme art by name. null when the theme has no such asset. */
  assetUrl: (name: string) => string | null;
}

export interface GameDefinition {
  id: GameId;
  /** Shown in the settings panel. */
  title: string;
  Component: ComponentType<GameProps>;
  /** Only for a game in which the student can choose moves. */
  moves?: {
    /** Whether finishing this many questions has earned a move. */
    due: (done: number, total: number) => boolean;
    /** How long a move needs on screen before the next question. */
    durationMs: number;
  };
}
