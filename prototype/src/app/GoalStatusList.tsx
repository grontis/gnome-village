import { goalStatus, type GoalStatus, type LogEvent, type Overrides } from '@/core';
import styles from './GoalStatusList.module.css';
import { findSkill, resolveFor, type Services } from './services';
import { describeGoal, percent } from './words';

function describe({ met, streak, needed, accuracy_needed }: GoalStatus): string {
  const rule = `probes in a row at ${percent(accuracy_needed)} or better`;
  return met ? `Goal met: ${needed} ${rule}` : `Goal not met yet: ${streak} of ${needed} ${rule}`;
}

/** Where each student stands on each goal, judged by the settings now in force. */
export function GoalStatusList({ services, events, overrides }: {
  services: Services;
  events: readonly LogEvent[];
  overrides: Overrides;
}) {
  const { content } = services;
  const rows = content.profiles.flatMap(({ student_code, goal_ids }) =>
    goal_ids.map((goal_id) => {
      const resolved = resolveFor(services, { student_code, goal_id }, overrides);
      return {
        student_code,
        config: resolved.config,
        goal: content.goals.find((goal) => goal.goal_id === goal_id),
        changed: resolved.config_version.startsWith('custom-'),
        status: goalStatus(events, { student_code, goal_id, ...resolved }),
      };
    }),
  );

  return (
    <section className="stack" aria-labelledby="goals-title">
      <h2 id="goals-title">Goals</h2>
      {rows.some((row) => row.changed) && (
        <p className="notice">
          Changed settings are in force. Goals are judged by these settings, so only probes with the same
          letters, choices and length count. Reset the settings to count only real probes.
        </p>
      )}
      <ul className={`plain-list ${styles.list}`}>
        {rows.map(({ student_code, config, goal, changed, status }) => (
          <li key={`${student_code} ${config.goal_id}`} className={styles.goal}>
            <span className={styles.mark} data-met={status.met} aria-hidden="true">{status.met && '✓'}</span>
            <div>
              <p>
                <strong>{student_code}</strong>,{' '}
                {describeGoal(findSkill(content, config.skill_id), goal?.items ?? config.items)}
              </p>
              {changed && (
                <p className="help">
                  Changed settings{overrides.items && `, with letters ${config.items.join(', ')}`}
                </p>
              )}
              <p>{describe(status)}</p>
              {!config.audio.prompts && (
                <p className="help">Prompts are in writing, so new probes do not count.</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
