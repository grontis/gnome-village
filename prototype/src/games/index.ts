import type { GameId } from '@/core';
import { gnomeVillage } from './gnome-village';
import { plain } from './plain';
import type { GameDefinition } from './types';

export { Asset } from './Asset';
export type { GameDefinition, GameProps, LanternState, TurnProps } from './types';

export const games: Record<GameId, GameDefinition> = {
  'gnome-village': gnomeVillage,
  plain,
};
