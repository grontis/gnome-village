import type { GameDefinition } from '../types';
import { PlainGame } from './PlainGame';

export const plain: GameDefinition = { id: 'plain', title: 'Plain', Component: PlainGame };
