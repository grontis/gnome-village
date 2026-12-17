import { useEffect, useId, useRef, type ReactNode, type SyntheticEvent } from 'react';

/** Closes the dialog around an element, which also puts focus back where it was. */
export function closeDialog(event: SyntheticEvent<HTMLElement>) {
  event.currentTarget.closest('dialog')?.close();
}

/**
 * A native modal dialog, open for as long as it is mounted. Escape closes it. Focus starts on the
 * title and not on the first button, so that holding Enter cannot open a dialog and confirm it.
 */
export function Dialog({ title, onClose, children }: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    titleRef.current?.focus();
  }, []);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby={titleId} onClose={onClose}>
      <div className="stack">
        <h2 ref={titleRef} id={titleId} tabIndex={-1}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}
