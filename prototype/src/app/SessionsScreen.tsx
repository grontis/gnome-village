import { useState, type FormEvent } from 'react';
import {
  summarizeSessions, voidReasonSchema, voidSession,
  type Content, type LogEvent, type Overrides, type SessionSummary, type VoidReason,
} from '@/core';
import { downloadCsv, sessionsCsv, trialsCsv } from '@/platform';
import { closeDialog, Dialog } from './Dialog';
import { GoalStatusList } from './GoalStatusList';
import { Message, type MessageContent } from './Message';
import { coreCtx, findSkill, type Services } from './services';
import styles from './SessionsScreen.module.css';
import {
  describeGoal, describeSession, describeStatus, localDateTime, minutes, percent, SESSION_TYPES, VOID_REASONS,
} from './words';

function VoidDialog({ session, onVoid, onClose }: {
  session: SessionSummary;
  onVoid: (reason: VoidReason) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<VoidReason | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason) return;
    closeDialog(event);
    onVoid(reason);
  }

  return (
    <Dialog title="Void this session?" onClose={onClose}>
      <p>{describeSession(session)}</p>
      <p>The session stays in the log, but it no longer counts. This cannot be undone.</p>
      <form className="stack" onSubmit={submit}>
        <fieldset className={styles.reasons}>
          <legend>Why should it not count?</legend>
          {voidReasonSchema.options.map((option) => (
            <label key={option} className="option">
              <input
                type="radio"
                name="reason"
                required
                checked={reason === option}
                onChange={() => setReason(option)}
              />
              {VOID_REASONS[option].choice}
            </label>
          ))}
        </fieldset>
        <div className="row">
          <button type="submit" className="button button-danger">Void the session</button>
          <button type="button" className="button" onClick={closeDialog}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteDialog({ onDelete, onClose }: { onDelete: () => void; onClose: () => void }) {
  return (
    <Dialog title="Delete all data?" onClose={onClose}>
      <p>
        Every session and every answer on this device will be deleted. This cannot be undone. Export the
        files first if you want to keep them.
      </p>
      <p>Your settings are kept.</p>
      <div className="row">
        <button
          type="button"
          className="button button-danger"
          onClick={(event) => {
            closeDialog(event);
            onDelete();
          }}
        >
          Delete everything
        </button>
        <button type="button" className="button" onClick={closeDialog}>Cancel</button>
      </div>
    </Dialog>
  );
}

function SessionTable({ content, sessions, onVoid }: {
  content: Content;
  sessions: readonly SessionSummary[];
  onVoid: (session: SessionSummary) => void;
}) {
  return (
    <div className={styles.scroller} role="region" aria-label="Table of past sessions" tabIndex={0}>
      <table className={styles.table} aria-label="Past sessions">
        <thead>
          <tr>
            <th scope="col">Date and time</th>
            <th scope="col">Student</th>
            <th scope="col">Type</th>
            <th scope="col">Goal</th>
            <th scope="col" className={styles.number}>Answered</th>
            <th scope="col" className={styles.number}>Correct</th>
            <th scope="col" className={styles.number}>Accuracy</th>
            <th scope="col" className={styles.number}>Active minutes</th>
            <th scope="col">Status</th>
            <th scope="col"><span className="visually-hidden">Action</span></th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((session) => (
            <tr key={session.session_id} className={session.void_reason ? styles.voided : undefined}>
              <th scope="row">{localDateTime(session.started_at, session.utc_offset_minutes)}</th>
              <td>{session.student_code}</td>
              <td>{SESSION_TYPES[session.session_type].name}</td>
              <td>{describeGoal(findSkill(content, session.skill_id), session.config.items)}</td>
              <td className={styles.number}>{session.questions_answered}</td>
              <td className={styles.number}>{session.correct}</td>
              <td className={styles.number}>{session.accuracy === null ? 'None' : percent(session.accuracy)}</td>
              <td className={styles.number}>{minutes(session.active_ms)}</td>
              <td>{describeStatus(session)}</td>
              <td>
                {session.status !== 'open' && !session.void_reason && (
                  <button
                    type="button"
                    className="button"
                    aria-label={`Void ${describeSession(session)}`}
                    onClick={() => onVoid(session)}
                  >
                    Void
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExportButton({ label, empty, onExport }: {
  label: string;
  /** Why there is nothing to export, or null when there is something. */
  empty: string | null;
  onExport: () => void;
}) {
  return (
    <div className="stack-small">
      <button type="button" className="button" disabled={empty !== null} onClick={onExport}>{label}</button>
      {empty && <p className="help">{empty}</p>}
    </div>
  );
}

export function SessionsScreen({ services, events, overrides }: {
  services: Services;
  events: readonly LogEvent[];
  overrides: Overrides;
}) {
  const { content, log } = services;
  const [voiding, setVoiding] = useState<SessionSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<MessageContent | null>(null);

  const sessions = summarizeSessions(events);
  const hasTrials = events.some((event) => event.event_type === 'trial');

  function voidOne(session: SessionSummary, reason: VoidReason) {
    const own = events.filter((event) => event.session_id === session.session_id);
    // A failed save is reported by the notice about unsaved answers.
    log.writer.write([voidSession(own, reason, coreCtx(services))]).catch(() => undefined);
    setMessage({ tone: 'good', text: `Voided: ${describeSession(session)}. It no longer counts.` });
  }

  async function deleteAll() {
    try {
      await log.deleteAll();
      setMessage({ tone: 'good', text: 'All sessions and answers are deleted. Your settings are kept.' });
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'danger', text: 'The data could not be deleted. Reload the page and try again.' });
    }
  }

  return (
    <div className="stack-large">
      <h1 tabIndex={-1}>Sessions</h1>
      <Message message={message} />

      <GoalStatusList services={services} events={events} overrides={overrides} />

      <section className="stack" aria-labelledby="past-title">
        <h2 id="past-title">Past sessions</h2>
        {sessions.length === 0 ? (
          <p>No sessions yet. They appear here once one has started.</p>
        ) : (
          <>
            <SessionTable content={content} sessions={[...sessions].reverse()} onVoid={setVoiding} />
            <p className="help">
              Correct means right first time, without a hint. Accuracy is correct out of answered. Active
              minutes leave out pauses.
            </p>
          </>
        )}
      </section>

      <section className="stack" aria-labelledby="export-title">
        <h2 id="export-title">Export</h2>
        <p>Both files open in Excel and Google Sheets. The sessions file is the one for IEP review.</p>
        <div className="row">
          <ExportButton
            label="Export sessions.csv"
            empty={sessions.length ? null : 'There are no sessions to export yet.'}
            onExport={() => downloadCsv('sessions.csv', sessionsCsv(sessions))}
          />
          <ExportButton
            label="Export trials.csv"
            empty={hasTrials ? null : 'There are no answers to export yet.'}
            onExport={() => downloadCsv('trials.csv', trialsCsv(events))}
          />
        </div>
      </section>

      <section className="stack" aria-labelledby="delete-title">
        <h2 id="delete-title">Delete</h2>
        <p>Removes every session and answer from this device. Settings are kept.</p>
        <div>
          <button
            type="button"
            className="button button-danger"
            disabled={events.length === 0}
            onClick={() => setDeleting(true)}
          >
            Delete all data
          </button>
        </div>
      </section>

      {voiding && (
        <VoidDialog
          session={voiding}
          onVoid={(reason) => voidOne(voiding, reason)}
          onClose={() => setVoiding(null)}
        />
      )}
      {deleting && <DeleteDialog onDelete={() => void deleteAll()} onClose={() => setDeleting(false)} />}
    </div>
  );
}
