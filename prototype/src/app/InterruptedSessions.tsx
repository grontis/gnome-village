import {
  openSessionIds, summarizeSessions, type Content, type LogEvent, type SessionSummary, type Skill,
} from '@/core';
import { findSkill, missingLetters } from './services';
import { localDateTime, SESSION_TYPES } from './words';

/** The skill, if it still has every letter that the session uses. */
function skillFor(content: Content, { skill_id, config }: SessionSummary): Skill | undefined {
  const skill = findSkill(content, skill_id);
  return missingLetters(skill, [...config.items, ...config.distractor_pool]).length ? undefined : skill;
}

/** Sessions that never ended, newest first, each with a choice of what to do. */
export function InterruptedSessions({ events, content, onContinue, onStop }: {
  events: readonly LogEvent[];
  content: Content;
  onContinue: (session: SessionSummary, skill: Skill) => void;
  onStop: (session: SessionSummary) => void;
}) {
  const summaries = new Map(summarizeSessions(events).map((session) => [session.session_id, session]));
  const open = openSessionIds(events).flatMap((id) => summaries.get(id) ?? []);
  if (!open.length) return null;

  return (
    <section className="notice notice-warm stack" aria-labelledby="interrupted-title">
      <h2 id="interrupted-title">
        {open.length === 1 ? 'A session was not finished' : `${open.length} sessions were not finished`}
      </h2>
      <ul className="plain-list stack">
        {open.map((session) => {
          const skill = skillFor(content, session);
          const descriptionId = `session-${session.session_id}`;
          return (
            <li key={session.session_id} className="row row-apart">
              <p id={descriptionId}>
                <strong>{session.student_code}, {SESSION_TYPES[session.session_type].name}</strong>, started{' '}
                {localDateTime(session.started_at, session.utc_offset_minutes)}
                {!skill && '. It cannot be continued, because its letters are no longer in the content files.'}
              </p>
              <div className="row">
                {skill && (
                  <button
                    type="button"
                    className="button button-primary"
                    aria-describedby={descriptionId}
                    onClick={() => onContinue(session, skill)}
                  >
                    Continue
                  </button>
                )}
                <button
                  type="button"
                  className="button"
                  aria-describedby={descriptionId}
                  onClick={() => onStop(session)}
                >
                  Stop this session
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
