import styles from './Asset.module.css';
import type { GameProps } from './types';

interface AssetProps {
  name: string;
  assetUrl: GameProps['assetUrl'];
  className?: string | undefined;
}

/** A piece of theme art. Always decorative: anything it means is also said in words. */
export function Asset({ name, assetUrl, className }: AssetProps) {
  const url = assetUrl(name);
  if (url === null) {
    return (
      <span className={[styles.missing, className].filter(Boolean).join(' ')} aria-hidden="true">
        {name}
      </span>
    );
  }
  return <img className={className} src={url} alt="" aria-hidden="true" draggable={false} />;
}
