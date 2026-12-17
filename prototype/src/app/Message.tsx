import { useEffect, useRef } from 'react';

export interface MessageContent {
  text: string;
  tone: 'good' | 'danger';
}

/**
 * Says what an action did. It takes focus, because the button that was pressed
 * has often gone by then. Each new object is announced, even with the same words.
 */
export function Message({ message }: { message: MessageContent | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) ref.current?.focus();
  }, [message]);
  return message && (
    <p ref={ref} tabIndex={-1} className={`notice notice-${message.tone}`}>
      {message.text}
    </p>
  );
}
