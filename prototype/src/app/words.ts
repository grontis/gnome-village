/** Plain-language names for what the log holds. */
import type { SessionSummary, SessionType, Skill, VoidReason } from '@/core';

export const SESSION_TYPES: Record<SessionType, { name: string; line: string }> = {
  baseline: { name: 'Baseline', line: 'A first look at what the student knows, before practice. No hints.' },
  probe: { name: 'Probe', line: 'A short check of progress. Only probes count towards the goal. No hints.' },
  play: { name: 'Play', line: 'Practice with hints and second tries. Does not count towards the goal.' },
};

export const VOID_REASONS: Record<VoidReason, { choice: string; status: string }> = {
  wrong_student: { choice: 'It was a different student', status: 'Voided: wrong student' },
  interrupted: { choice: 'The student was interrupted', status: 'Voided: interrupted' },
  helped: { choice: 'Someone helped the student', status: 'Voided: student was helped' },
  other: { choice: 'Another reason', status: 'Voided: other reason' },
};

const STATUS: Record<SessionSummary['status'], string> = {
  completed: 'Finished',
  stopped: 'Stopped early',
  open: 'Not finished',
};

export function describeStatus({ status, void_reason, session_type, all_audio }: SessionSummary): string {
  if (void_reason) return VOID_REASONS[void_reason].status;
  if (status === 'completed' && session_type !== 'play' && !all_audio) {
    return 'Finished. Does not count: not every prompt was spoken';
  }
  return STATUS[status];
}

/** For example "Uppercase letters: A, B, C, D". */
export function describeGoal(skill: Skill | undefined, items: readonly string[]): string {
  const letters = items.map((id) => skill?.items.find((item) => item.item_id === id)?.label ?? id);
  return `${skill?.name ?? 'Letters'}: ${letters.join(', ')}`;
}

/** For example "1.6". */
export function minutes(ms: number): string {
  return (ms / 60_000).toFixed(1);
}

const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** For example "Dec 16". */
export function localDay(utc: string, utcOffsetMinutes: number): string {
  return monthDay.format(new Date(Date.parse(utc) + utcOffsetMinutes * 60_000));
}

const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
});

/** Date and time on the clock of the device that ran the session, wherever it is read. */
export function localDateTime(utc: string, utcOffsetMinutes: number): string {
  const text = dateTime.format(new Date(Date.parse(utc) + utcOffsetMinutes * 60_000));
  // Keeps "9:00 AM" on one line in a narrow column.
  return text.replace(/ (?=[AP]M$)/, '\u00a0');
}

/** For example "S-001, Probe, Dec 16, 2026, 9:00 AM". */
export function describeSession(session: SessionSummary): string {
  const { student_code, session_type, started_at, utc_offset_minutes } = session;
  return `${student_code}, ${SESSION_TYPES[session_type].name}, ${localDateTime(started_at, utc_offset_minutes)}`;
}

const percentage = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 1 });

export function percent(fraction: number): string {
  return percentage.format(fraction);
}
