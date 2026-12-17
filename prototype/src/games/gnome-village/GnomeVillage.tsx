import type { CSSProperties } from 'react';
import { PickOne } from '@/templates';
import { Asset } from '../Asset';
import type { GameProps } from '../types';
import type { AssetName } from './assets';
import styles from './GnomeVillage.module.css';
import { Lanterns } from './Lanterns';

/** A misty wood at dusk. It clears as the session goes on, and lit lanterns warm it. */
export function GnomeVillage({ activity, lanterns, done, total, lastSignal, assetUrl }: GameProps) {
  const cleared = total > 0 ? done / total : 0;
  const litCount = lanterns.filter((lantern) => lantern.lit).length;
  const cheering = activity.view.feedback?.kind === 'correct';
  const art = (name: AssetName, className: string | undefined) => (
    <Asset name={name} assetUrl={assetUrl} className={className} />
  );
  const sceneStyle = {
    '--cleared': cleared,
    '--warmth': lanterns.length > 0 ? litCount / lanterns.length : 0,
  } as CSSProperties;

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
        {art('house.large', styles.largeHouse)}
        {art('fog', styles.nearFog)}
        <div className={[styles.gnome, cheering && styles.cheering].filter(Boolean).join(' ')}>
          {art(cheering ? 'gnome.happy' : 'gnome.resting', styles.gnomeArt)}
        </div>
      </div>
      <div className={styles.content}>
        <Lanterns lanterns={lanterns} lastSignal={lastSignal} assetUrl={assetUrl} />
        <div className={styles.activity}>
          <PickOne {...activity} />
        </div>
      </div>
    </div>
  );
}
