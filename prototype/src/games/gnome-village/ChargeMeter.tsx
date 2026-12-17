import { Asset } from '../Asset';
import type { GameProps } from '../types';
import type { AssetName } from './assets';
import styles from './ChargeMeter.module.css';

/** The sparks collected towards the hero's next move. */
export function ChargeMeter({ charge, needed, assetUrl }: {
  charge: number;
  needed: number;
  assetUrl: GameProps['assetUrl'];
}) {
  if (needed === 0) return null;
  return (
    <div className={styles.meter}>
      {Array.from({ length: needed }, (_, index) => {
        const art: AssetName = index < charge ? 'spark.full' : 'spark.empty';
        return <Asset key={`${index} ${art}`} name={art} assetUrl={assetUrl} className={styles.spark} />;
      })}
    </div>
  );
}
