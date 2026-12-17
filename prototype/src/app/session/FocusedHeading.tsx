import { useEffect, useRef } from 'react';
import styles from './SessionScreen.module.css';

/** Takes focus when it appears, so that keyboard and screen reader users land on the new state. */
export function FocusedHeading({ children }: { children: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <h1 ref={heading} tabIndex={-1} className={styles.heading}>
      {children}
    </h1>
  );
}
