import { PickOne } from '@/templates';
import type { GameProps } from '../types';
import styles from './PlainGame.module.css';

/** The activity with nothing around it. Every baseline and probe uses this. */
export function PlainGame({ activity, done, total }: GameProps) {
  return (
    <div className={styles.game}>
      <div
        className={styles.track}
        role="progressbar"
        aria-label="Progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={`${done} of ${total} done`}
      >
        <div className={styles.fill} style={{ transform: `scaleX(${total > 0 ? done / total : 0})` }} />
      </div>
      <div className={styles.activity}>
        <PickOne {...activity} />
      </div>
    </div>
  );
}
