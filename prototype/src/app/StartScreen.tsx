import { useId, useState, type FormEvent, type ReactNode } from 'react';
import {
  playProgress, restoreSession, sessionTypeSchema, step,
  type LogEvent, type Overrides, type Profile, type ResolvedConfig, type SessionSummary, type Skill,
} from '@/core';
import { closeDialog, Dialog } from './Dialog';
import { InterruptedSessions } from './InterruptedSessions';
import { Message, type MessageContent } from './Message';
import { ROUTES } from './route';
import {
  coreCtx, findSkill, overridesProblem, resolveFor, sessionDeps, type Services, type SessionChoice,
} from './services';
import { continueController, startController, type SessionController } from './session/controller';
import styles from './StartScreen.module.css';
import { describeGoal, describeSession, SESSION_TYPES } from './words';

export interface StartScreenProps {
  services: Services;
  events: readonly LogEvent[];
  overrides: Overrides;
  choice: SessionChoice;
  onChoose: (choice: SessionChoice) => void;
  onRun: (controller: SessionController, skill: Skill) => void;
}

function describeSetup({ display, audio, input }: ResolvedConfig): string {
  return [
    `${display.choices} choices in play`,
    `${display.target_size} buttons`,
    audio.prompts ? 'spoken prompts' : 'written prompts',
    ...(input.uses_switch ? ['uses a switch'] : []),
  ].join(', ');
}

/** What the core needs to rebuild an interrupted session. */
function recordOf(events: readonly LogEvent[], { session_id, student_code, skill_id }: SessionSummary) {
  return {
    events: events.filter((event) => event.session_id === session_id),
    prior: playProgress(events, { student_code, skill_id, exclude_session_id: session_id }),
  };
}

function Option({ name, checked, onSelect, title, help }: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  help?: string;
}) {
  const id = useId();
  return (
    <label className="option">
      <input
        type="radio"
        name={name}
        checked={checked}
        aria-labelledby={`${id}-title`}
        aria-describedby={help && `${id}-help`}
        onChange={onSelect}
      />
      <span>
        <strong id={`${id}-title`}>{title}</strong>
        {help && <span id={`${id}-help`} className="help">{help}</span>}
      </span>
    </label>
  );
}

function OptionGroup({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className={styles.group}>
      <legend>{legend}</legend>
      <div className={styles.options}>{children}</div>
    </fieldset>
  );
}

function StopDialog({ session, onStop, onClose }: {
  session: SessionSummary;
  onStop: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="Stop this session?" onClose={onClose}>
      <p>{describeSession(session)}</p>
      <p>The answers so far are kept, but the session cannot be continued afterwards.</p>
      <div className="row">
        <button
          type="button"
          className="button button-danger"
          onClick={(event) => {
            closeDialog(event);
            onStop();
          }}
        >
          Stop the session
        </button>
        <button type="button" className="button" onClick={closeDialog}>Cancel</button>
      </div>
    </Dialog>
  );
}

export function StartScreen({ services, events, overrides, choice, onChoose, onRun }: StartScreenProps) {
  const { content, speech, log, clock } = services;
  const [message, setMessage] = useState<MessageContent | null>(null);
  const [stopping, setStopping] = useState<SessionSummary | null>(null);

  const profile = content.profiles.find(({ student_code }) => student_code === choice.student_code);
  const goals = content.goals.filter(({ goal_id }) => profile?.goal_ids.includes(goal_id));
  const problem = overridesProblem(services, choice, overrides);
  const inForce = problem ? {} : overrides;
  const { config, config_version } = resolveFor(services, choice, inForce);
  const skill = findSkill(content, config.skill_id);

  function attempt(action: () => void) {
    try {
      action();
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'danger', text: 'That did not work. Reload the page and try again.' });
    }
  }

  // Nothing here waits: the browser allows sound only straight after the click.
  function start(event: FormEvent) {
    event.preventDefault();
    if (!skill) return;
    attempt(() => {
      const { student_code, session_type } = choice;
      const controller = startController(sessionDeps(services, skill), {
        config,
        start: {
          student_code,
          session_type,
          config_version,
          seed: services.randomSeed(),
          utc_offset_minutes: clock.utcOffsetMinutes(),
          prior: playProgress(events, { student_code, skill_id: skill.skill_id }),
        },
      });
      onRun(controller, skill);
    });
  }

  function continueSession(session: SessionSummary, sessionSkill: Skill) {
    attempt(() => {
      onRun(continueController(sessionDeps(services, sessionSkill), recordOf(events, session)), sessionSkill);
    });
  }

  function stopSession(session: SessionSummary) {
    attempt(() => {
      const record = recordOf(events, session);
      const ended = step(restoreSession(record.events, record.prior), { type: 'end' }, coreCtx(services));
      // A failed save is reported by the notice about unsaved answers.
      log.writer.write(ended.events).catch(() => undefined);
      setMessage({ tone: 'good', text: `Stopped: ${describeSession(session)}.` });
    });
  }

  /** The choice as it would be for another student, whose goals may be different. */
  function choiceFor({ student_code, goal_ids }: Profile): SessionChoice {
    const goal_id = goal_ids.includes(choice.goal_id) ? choice.goal_id : goal_ids[0];
    return { ...choice, student_code, goal_id: goal_id ?? choice.goal_id };
  }

  return (
    <div className="stack-large">
      <InterruptedSessions
        events={events}
        content={content}
        onContinue={continueSession}
        onStop={setStopping}
      />
      <Message message={message} />

      <div className="stack">
        <h1 tabIndex={-1}>Start a session</h1>
        <p>Sample data only. Do not enter student information.</p>
      </div>

      <form className={styles.form} onSubmit={start}>
        <OptionGroup legend="Sample student">
          {content.profiles.map((student) => (
            <Option
              key={student.student_code}
              name="student"
              checked={student.student_code === choice.student_code}
              onSelect={() => onChoose(choiceFor(student))}
              title={student.student_code}
              help={describeSetup(resolveFor(services, choiceFor(student), inForce).config)}
            />
          ))}
        </OptionGroup>

        <OptionGroup legend="Goal">
          {goals.map(({ goal_id, skill_id, items }) => (
            <Option
              key={goal_id}
              name="goal"
              checked={goal_id === choice.goal_id}
              onSelect={() => onChoose({ ...choice, goal_id })}
              title={describeGoal(findSkill(content, skill_id), items)}
            />
          ))}
        </OptionGroup>

        <OptionGroup legend="Session type">
          {sessionTypeSchema.options.map((type) => (
            <Option
              key={type}
              name="session-type"
              checked={type === choice.session_type}
              onSelect={() => onChoose({ ...choice, session_type: type })}
              title={SESSION_TYPES[type].name}
              help={SESSION_TYPES[type].line}
            />
          ))}
        </OptionGroup>

        {!speech.available && (
          <p className="notice">
            This device has no voice of its own, so prompts will be shown in writing. Probes with written
            prompts do not count towards the goal.
          </p>
        )}
        {speech.available && !config.audio.prompts && (
          <p className="notice">
            {choice.student_code} has spoken prompts turned off, so prompts will be shown in writing. Probes
            with written prompts do not count towards the goal.
          </p>
        )}
        {problem && (
          <p className="notice notice-danger">
            The changed settings do not work with this goal. {problem}{' '}
            <a href={ROUTES.settings.href}>Change the settings</a>
          </p>
        )}
        {!problem && config_version.startsWith('custom-') && (
          <p className="notice">
            Some settings have been changed, so this session will be marked as custom.{' '}
            {overrides.items && `Letters in use: ${config.items.join(', ')}. `}
            <a href={ROUTES.settings.href}>See the settings</a>
          </p>
        )}

        <div>
          <button type="submit" className={`button button-primary ${styles.start}`} disabled={problem !== null}>
            Start
          </button>
        </div>
      </form>

      {stopping && (
        <StopDialog
          session={stopping}
          onStop={() => stopSession(stopping)}
          onClose={() => setStopping(null)}
        />
      )}
    </div>
  );
}
