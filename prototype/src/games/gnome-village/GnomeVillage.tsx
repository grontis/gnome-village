import type { CSSProperties } from 'react';
import { PickAny, PickOne } from '@/templates';
import { Asset } from '../Asset';
import type { GameProps } from '../types';
import type { AssetName } from './assets';
import { battleAt, type Battle } from './battle';
import { ChargeMeter } from './ChargeMeter';
import styles from './GnomeVillage.module.css';
import { Lanterns } from './Lanterns';
import { movesFor } from './moves';

/**
 * A misty wood at dusk, with a sleepy fog creature on the village. Each finished question charges
 * the hero, and each full charge is a move that pushes the creature back. The student may get to choose
 * the move, and every one does the same. Nothing is ever lost.
 */
export function GnomeVillage({ activity, lanterns, done, total, turn, lastSignal, assetUrl }: GameProps) {
  const litCount = lanterns.filter((lantern) => lantern.lit).length;
  const cheering = activity.view.feedback?.kind === 'correct';
  const after = battleAt(done, total);
  // Not read from lastSignal: if the same answer lit a lantern, that is the signal it holds.
  const charged = cheering && after.movesDone > 0 && after.charge === 0;
  const waiting = turn !== null && turn.made === null;
  const casting = charged && !waiting;
  // The meter stays full until the move has been made.
  const usedUp = battleAt(done - 1, total).needed;
  const full = { charge: usedUp, needed: usedUp };
  const battle = waiting ? { ...after, ...full, movesDone: after.movesDone - 1 } : after;
  const meter = casting ? full : battle;
  const moves = movesFor(activity.view.choices.length);
  const effect = moves.find(({ id }) => id === turn?.made)?.effect ?? 'beam';
  const won = battle.movesDone === battle.moves;

  const art = (name: AssetName, className: string | undefined) => (
    <Asset name={name} assetUrl={assetUrl} className={className} />
  );
  const sceneStyle = {
    '--cleared': battle.movesDone / battle.moves,
    '--warmth': lanterns.length > 0 ? litCount / lanterns.length : 0,
  } as CSSProperties;
  const pose = cheering ? 'gnome.happy' : 'gnome.resting';

  return (
    <div className={styles.game} data-motion={activity.reducedMotion ? 'reduced' : 'full'}>
      <div className={styles.scene} style={sceneStyle} aria-hidden="true">
        {art('background', styles.background)}
        <div className={styles.warmth} />
        {art('fog', styles.farFog)}
        {art('tree.near', styles.leftTree)}
        {art('tree.near', styles.rightTree)}
        {art('ground', styles.ground)}
        {art('house.small', styles.smallHouse)}
        {art(won ? 'house.lit' : 'house.large', styles.largeHouse)}
        {art('fog', styles.nearFog)}
        {casting && art(effect, styles.beam)}
        <div className={cx(styles.creature, won && styles.gone)}>
          {art(casting ? 'creature.pushed' : 'creature.sleepy', styles.creatureArt)}
        </div>
        <div className={cx(styles.gnome, cheering && !casting && styles.cheering)}>
          {art(casting ? 'gnome.casting' : pose, styles.gnomeArt)}
        </div>
        <div className={styles.meter}>
          <ChargeMeter charge={meter.charge} needed={meter.needed} assetUrl={assetUrl} />
        </div>
      </div>
      <div className={styles.content}>
        <p className="visually-hidden">{statusSentence(battle)}</p>
        <Lanterns lanterns={lanterns} lastSignal={lastSignal} assetUrl={assetUrl} />
        <div className={styles.activity}>
          {turn && (turn.open || turn.made !== null) ? (
            <PickAny
              prompt={turn.prompt}
              options={moves.map(({ id, label, picture }) => ({ id, label, picture: art(picture, undefined) }))}
              chosen={turn.made}
              onChoose={turn.onMove}
              targetSize={activity.targetSize}
              reducedMotion={activity.reducedMotion}
            />
          ) : (
            <PickOne {...activity} />
          )}
        </div>
      </div>
    </div>
  );
}

function statusSentence({ moves, movesDone, charge, needed }: Battle): string {
  if (movesDone === moves) return 'The hero has cleared the fog from the village.';
  return `The hero has ${charge} of ${needed} sparks, and has made ${movesDone} of ${moves} moves.`;
}

function cx(...names: (string | false | undefined)[]): string {
  return names.filter(Boolean).join(' ');
}
