import { useState, type CSSProperties } from 'react';
import { Asset } from '../Asset';
import type { GameProps, LanternState } from '../types';
import type { AssetName } from './assets';
import styles from './Lanterns.module.css';

type LanternsProps = Pick<GameProps, 'lanterns' | 'lastSignal' | 'assetUrl'>;

/** The garland of lanterns, one for each letter. */
export function Lanterns({ lanterns, lastSignal, assetUrl }: LanternsProps) {
  const flare = useFlare(lastSignal);
  const count = lanterns.length;
  const rowsWide = Math.ceil(count / 13);
  const rowsTall = Math.ceil(count / 9);
  const style = {
    '--rows-wide': rowsWide,
    '--columns-wide': Math.ceil(count / rowsWide),
    '--rows-tall': rowsTall,
    '--columns-tall': Math.ceil(count / rowsTall),
  } as CSSProperties;

  return (
    <div className={styles.strip} style={style}>
      <p className="visually-hidden">{statusSentence(lanterns)}</p>
      <div className={styles.garland} aria-hidden="true">
        {lanterns.map((lantern) => (
          <Lantern
            key={lantern.itemId}
            lantern={lantern}
            flareId={flare?.itemId === lantern.itemId ? flare.id : null}
            assetUrl={assetUrl}
          />
        ))}
      </div>
    </div>
  );
}

interface LanternProps {
  lantern: LanternState;
  flareId: number | null;
  assetUrl: GameProps['assetUrl'];
}

function Lantern({ lantern, flareId, assetUrl }: LanternProps) {
  const art: AssetName = lantern.lit ? 'lantern.lit' : 'lantern.unlit';
  const style = { '--progress': lantern.lit ? 1 : lantern.progress } as CSSProperties;
  return (
    <div className={[styles.cell, lantern.lit && styles.lit].filter(Boolean).join(' ')} style={style}>
      <div className={styles.glow} />
      {flareId !== null && <div key={flareId} className={styles.flare} />}
      <Asset name={art} assetUrl={assetUrl} className={styles.art} />
      <Asset name="lantern.fog" assetUrl={assetUrl} className={styles.fog} />
      <span className={styles.tag}>{lantern.label}</span>
    </div>
  );
}

/** Remembers the last lantern lit, so its flare can finish after the next signal arrives. */
function useFlare(lastSignal: GameProps['lastSignal']): { id: number; itemId: string } | null {
  const [flare, setFlare] = useState<{ id: number; itemId: string } | null>(null);
  if (lastSignal?.signal.type === 'item_lit' && lastSignal.id !== flare?.id) {
    const next = { id: lastSignal.id, itemId: lastSignal.signal.itemId };
    setFlare(next);
    return next;
  }
  return flare;
}

function statusSentence(lanterns: readonly LanternState[]): string {
  const lit = lanterns.filter((lantern) => lantern.lit);
  if (lit.length === 0) return `None of the ${lanterns.length} lanterns are lit yet.`;
  const letters = lit.map((lantern) => lantern.label).join(', ');
  return `${lit.length} of ${lanterns.length} lanterns lit: ${letters}.`;
}
