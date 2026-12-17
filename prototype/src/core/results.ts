import { addTrial, isUnaidedCorrect, lightEarned, NO_PROGRESS } from './progress';
import type {
  GoalStatus, LogEvent, PlayProgress, ResolvedConfig, SessionStartedEvent, SessionSummary, TrialEvent,
} from './types';

/** One session, read from its events. */
interface SessionLog {
  started: SessionStartedEvent;
  /** In the order they were given. */
  trials: TrialEvent[];
  status: SessionSummary['status'];
  void_reason: SessionSummary['void_reason'];
}

/** One summary per session, oldest first. */
export function summarizeSessions(events: readonly LogEvent[]): SessionSummary[] {
  return readSessions(events).map(summarize);
}

/** Which letters a student has lit, and how far along the others are. Voided sessions are left out. */
export function playProgress(
  events: readonly LogEvent[],
  who: { student_code: string; skill_id: string; exclude_session_id?: string },
): PlayProgress {
  const sessions = readSessions(events).filter(
    ({ started, void_reason }) =>
      started.session_type === 'play' &&
      started.student_code === who.student_code &&
      started.config.skill_id === who.skill_id &&
      started.session_id !== who.exclude_session_id &&
      void_reason === null,
  );
  let progress = NO_PROGRESS;
  for (const { started, trials } of sessions) {
    const { light_after } = started.config.play;
    progress = lightEarned(progress, light_after);
    for (const trial of trials) progress = addTrial(progress, trial, light_after);
  }
  return progress;
}

/** Whether the goal is met under the given configuration. */
export function goalStatus(
  events: readonly LogEvent[],
  who: { student_code: string; goal_id: string; config: ResolvedConfig; config_version: string },
): GoalStatus {
  const { accuracy: accuracy_needed, consecutive_probes: needed } = who.config.mastery;
  const probes = summarizeSessions(events).filter(
    (session) =>
      session.session_type === 'probe' &&
      session.student_code === who.student_code &&
      session.goal_id === who.goal_id &&
      session.status === 'completed' &&
      session.void_reason === null &&
      session.all_audio &&
      (!isCustom(session.config_version) || isCustom(who.config_version)) &&
      hasSameForm(session.config, who.config),
  );
  const lastMiss = probes.findLastIndex((probe) => (probe.accuracy ?? 0) < accuracy_needed);
  const streak = probes.length - 1 - lastMiss;
  return { met: streak >= needed, streak, needed, accuracy_needed, probes };
}

/** Sessions with no session_ended event, newest first. */
export function openSessionIds(events: readonly LogEvent[]): string[] {
  return readSessions(events)
    .filter((session) => session.status === 'open')
    .map((session) => session.started.session_id)
    .reverse();
}

/** Every session that has a start, oldest first. The events may come in any order. */
function readSessions(events: readonly LogEvent[]): SessionLog[] {
  const bySession = new Map<string, LogEvent[]>();
  for (const event of events) {
    const own = bySession.get(event.session_id);
    if (own) own.push(event);
    else bySession.set(event.session_id, [event]);
  }
  return [...bySession.values()]
    .flatMap(readSession)
    .sort((a, b) => compareText(a.started.timestamp, b.started.timestamp));
}

function readSession(events: readonly LogEvent[]): SessionLog[] {
  const log = [...events].sort((a, b) => a.seq - b.seq);
  const started = log.find((event) => event.event_type === 'session_started');
  if (!started) return [];
  return [
    {
      started,
      trials: log.filter((event) => event.event_type === 'trial'),
      status: log.find((event) => event.event_type === 'session_ended')?.reason ?? 'open',
      void_reason: log.find((event) => event.event_type === 'session_voided')?.reason ?? null,
    },
  ];
}

function summarize({ started, trials, status, void_reason }: SessionLog): SessionSummary {
  const questions_answered = new Set(trials.map((trial) => trial.presentation_index)).size;
  const correct = trials.filter(isUnaidedCorrect).length;
  return {
    session_id: started.session_id,
    student_code: started.student_code,
    session_type: started.session_type,
    goal_id: started.goal_id,
    skill_id: started.config.skill_id,
    config: started.config,
    config_version: started.config_version,
    started_at: started.timestamp,
    utc_offset_minutes: started.utc_offset_minutes,
    questions_answered,
    correct,
    accuracy: questions_answered === 0 ? null : correct / questions_answered,
    status,
    void_reason,
    all_audio: trials.length > 0 && trials.every((trial) => trial.prompt_modality === 'audio'),
  };
}

function isCustom(configVersion: string): boolean {
  return configVersion.startsWith('custom-');
}

/** Whether both give the same probe. Order counts, because the order of the letters changes the form. */
function hasSameForm(a: ResolvedConfig, b: ResolvedConfig): boolean {
  return (
    isSameList(a.items, b.items) &&
    isSameList(a.distractor_pool, b.distractor_pool) &&
    a.choices_shown === b.choices_shown &&
    a.probe.trials_per_item === b.probe.trials_per_item &&
    a.probe.form_seed === b.probe.form_seed
  );
}

function isSameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
