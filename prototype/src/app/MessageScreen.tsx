import type { ReactNode } from 'react';

/** A full page for when the app cannot run. */
export function MessageScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="page page-narrow">
      <div className="card stack">
        <h1>{title}</h1>
        {children}
        <div>
          <button type="button" className="button button-primary" onClick={() => window.location.reload()}>
            Reload the page
          </button>
        </div>
      </div>
    </main>
  );
}
