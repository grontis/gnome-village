import type { GoalStatus, SessionSummary } from '@/core';
import styles from './ProgressGraph.module.css';
import { localDateTime, localDay, percent, SESSION_TYPES } from './words';

const WIDTH = 440;
const HEIGHT = 196;
const PLOT = { left: 66, right: 422, top: 14, bottom: 160 };
/** About as many dates as fit side by side. */
const MOST_DATES = 6;

/**
 * Accuracy in each baseline and probe against the goal, in the order they were run. The phases are
 * divided by a line and never joined, as is usual for graphs of an intervention.
 */
export function ProgressGraph({ status }: { status: GoalStatus }) {
  const sessions = [...status.baselines, ...status.probes]
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  if (sessions.length === 0) return null;

  const slot = (PLOT.right - PLOT.left) / sessions.length;
  const points = sessions.map((session, index) => ({
    session,
    x: PLOT.left + slot * (index + 0.5),
    y: yOf(session.accuracy ?? 0),
  }));
  const steps = points.slice(1).map((to, index) => ({ from: points[index]!, to }));
  const isSamePhase = ({ from, to }: (typeof steps)[number]) =>
    from.session.session_type === to.session.session_type;
  const dateEvery = Math.ceil(sessions.length / MOST_DATES);
  const goal = status.accuracy_needed;

  return (
    <figure className={styles.figure}>
      <svg className={styles.graph} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={inWords(status)}>
        {[0, 0.5, 1].map((level) => (
          <g key={level}>
            <line className={styles.grid} x1={PLOT.left} x2={PLOT.right} y1={yOf(level)} y2={yOf(level)} />
            {/* Gives way to the goal's label when the two would touch. */}
            {Math.abs(yOf(level) - yOf(goal)) > 16 && (
              <text className={styles.tick} x={PLOT.left - 8} y={yOf(level)} dy="0.35em">{percent(level)}</text>
            )}
          </g>
        ))}
        <line className={styles.goal} x1={PLOT.left} x2={PLOT.right} y1={yOf(goal)} y2={yOf(goal)} />
        <text className={styles.goalLabel} x={PLOT.left - 8} y={yOf(goal)} dy="0.35em">Goal {percent(goal)}</text>

        {steps.map((step) => {
          const { from, to } = step;
          const middle = (from.x + to.x) / 2;
          return isSamePhase(step)
            ? <line key={to.session.session_id} className={styles.line} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
            : <line key={to.session.session_id} className={styles.phase} x1={middle} x2={middle} y1={4} y2={PLOT.bottom} />;
        })}
        {points.map(({ session, x, y }, index) => (
          <g key={session.session_id}>
            <Marker type={session.session_type} x={x} y={y} />
            {/* Larger than the marker, so that it is easy to point at. */}
            <circle className={styles.target} cx={x} cy={y} r="14">
              <title>{pointInWords(session)}</title>
            </circle>
            {(sessions.length - 1 - index) % dateEvery === 0 && (
              <text className={styles.date} x={x} y={PLOT.bottom + 22}>
                {localDay(session.started_at, session.utc_offset_minutes)}
              </text>
            )}
          </g>
        ))}
      </svg>

      <figcaption className={styles.caption}>
        <span className={styles.key}><MarkerSample type="baseline" /> Baseline</span>
        <span className={styles.key}><MarkerSample type="probe" /> Probe</span>
        <span className="help">Voided, unfinished and unspoken sessions are left out.</span>
      </figcaption>
      <details className={styles.details}>
        <summary>Show as a table</summary>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Date and time</th>
              <th scope="col">Type</th>
              <th scope="col">Correct</th>
              <th scope="col">Accuracy</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((session) => (
              <tr key={session.session_id}>
                <td>{localDateTime(session.started_at, session.utc_offset_minutes)}</td>
                <td>{SESSION_TYPES[session.session_type].name}</td>
                <td>{session.correct} of {session.questions_answered}</td>
                <td>{percent(session.accuracy ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function Marker({ type, x, y }: { type: SessionSummary['session_type']; x: number; y: number }) {
  return type === 'baseline'
    ? <rect className={styles.baseline} x={x - 5} y={y - 5} width="10" height="10" />
    : <circle className={styles.probe} cx={x} cy={y} r="5.5" />;
}

function MarkerSample({ type }: { type: SessionSummary['session_type'] }) {
  return (
    <svg width="16" height="16" aria-hidden="true">
      <Marker type={type} x={8} y={8} />
    </svg>
  );
}

function yOf(accuracy: number): number {
  return PLOT.bottom - accuracy * (PLOT.bottom - PLOT.top);
}

function pointInWords(session: SessionSummary): string {
  const { started_at, utc_offset_minutes, session_type, correct, questions_answered, accuracy } = session;
  return `${SESSION_TYPES[session_type].name}, ${localDateTime(started_at, utc_offset_minutes)}: `
    + `${percent(accuracy ?? 0)}, ${correct} of ${questions_answered}`;
}

/** For example "Graph of accuracy. Latest baseline: 37.5%. Probes: 87.5%, 100%. Goal: 80%." */
function inWords({ baselines, probes, accuracy_needed }: GoalStatus): string {
  const listed = (sessions: readonly SessionSummary[]) =>
    sessions.map((session) => percent(session.accuracy ?? 0)).join(', ') || 'none yet';
  return `Graph of accuracy. Baseline: ${listed(baselines)}. Probes: ${listed(probes)}. Goal: ${percent(accuracy_needed)}.`;
}
