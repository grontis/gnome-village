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

export interface GameProps {
  /** Passed straight to the activity template. */
  activity: PickOneProps;
  lanterns: readonly LanternState[];
  /** Questions finished in this session. */
  done: number;
  total: number;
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
}
