/** How far the hero has got. Worked out from the questions finished, so nothing needs storing. */
export interface Battle {
  /** Moves in the whole session. */
  moves: number;
  movesDone: number;
  /** Sparks collected towards the next move. */
  charge: number;
  /** Sparks the next move takes: 2 or 3. 0 once every move is made. */
  needed: number;
}

/**
 * Shares the session's questions out between moves of 2 or 3 sparks, so that
 * the last question always completes the last move.
 */
export function battleAt(done: number, total: number): Battle {
  const moves = Math.ceil(total / 3);
  const endOf = (move: number) => Math.floor((move * total) / moves);
  let movesDone = 0;
  while (movesDone < moves && endOf(movesDone + 1) <= done) movesDone += 1;
  if (movesDone === moves) return { moves, movesDone, charge: 0, needed: 0 };
  const start = endOf(movesDone);
  return { moves, movesDone, charge: done - start, needed: endOf(movesDone + 1) - start };
}
