import type { GameDefinition } from '../types';
import { battleAt } from './battle';
import { GnomeVillage } from './GnomeVillage';

export const gnomeVillage: GameDefinition = {
  id: 'gnome-village',
  title: 'Gnome village',
  Component: GnomeVillage,
  moves: {
    due: (done, total) => done > 0 && battleAt(done, total).charge === 0,
    // The move itself is over within 1.2 seconds. See GnomeVillage.module.css.
    durationMs: 1800,
  },
};
