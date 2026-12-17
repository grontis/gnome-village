import { useState } from 'react';
import type { LogEvent } from '@/core';
import { downloadCsv, trialsCsv } from '@/platform';
import type { EventLog } from './event-log';

/** Shown when the browser refused to save. Nothing is lost until the page closes. */
export function UnsavedNotice({ log, unsaved }: { log: EventLog; unsaved: readonly LogEvent[] }) {
  const [retryFailed, setRetryFailed] = useState(false);
  const hasTrials = unsaved.some((event) => event.event_type === 'trial');

  return (
    <section className="notice notice-danger stack" aria-labelledby="unsaved-title">
      <h2 id="unsaved-title">Some records are not saved yet</h2>
      <p>The browser could not save them. They are kept only until this page is closed or reloaded.</p>
      <div className="row">
        <button
          type="button"
          className="button button-primary"
          onClick={() => {
            setRetryFailed(false);
            log.writer.retry().catch(() => setRetryFailed(true));
          }}
        >
          Try to save again
        </button>
        {hasTrials && (
          <button
            type="button"
            className="button"
            onClick={() => downloadCsv('unsaved-answers.csv', trialsCsv(unsaved))}
          >
            Download unsaved answers
          </button>
        )}
      </div>
      <p role="status">{retryFailed && 'That did not work. Nothing has been lost, but do not close this page yet.'}</p>
    </section>
  );
}
