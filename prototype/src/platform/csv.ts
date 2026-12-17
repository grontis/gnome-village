import type { LogEvent, SessionSummary, TrialEvent } from '@/core';

type Cell = string | number | boolean;
interface Column<Row> {
  header: string;
  value: (row: Row) => Cell;
}

/** Tells Excel that the file is UTF-8. */
const BYTE_ORDER_MARK = '﻿';
const LINE_END = '\r\n';

const SESSION_COLUMNS: readonly Column<SessionSummary>[] = [
  { header: 'Student code', value: (session) => session.student_code },
  { header: 'Date', value: localDate },
  { header: 'Session type', value: (session) => session.session_type },
  { header: 'Goal', value: (session) => session.goal_id },
  { header: 'Questions answered', value: (session) => session.questions_answered },
  { header: 'Number correct', value: (session) => session.correct },
  { header: 'Accuracy', value: (session) => percentage(session.accuracy) },
  { header: 'Active minutes', value: (session) => minutes(session.active_ms) },
  { header: 'Completed', value: (session) => yesNo(session.status === 'completed') },
  { header: 'Voided', value: (session) => yesNo(session.void_reason !== null) },
  { header: 'Configuration version', value: (session) => session.config_version },
  { header: 'Session ID', value: (session) => session.session_id },
];

/** In the order of the field table in technical-design.md, then the fields the spec added. */
const TRIAL_FIELDS = [
  'event_id', 'student_code', 'session_id', 'session_type', 'skill_id', 'item_id', 'choices_shown',
  'response', 'correct', 'prompt_level', 'retry_count', 'response_ms', 'timestamp', 'app_version', 'seq',
  'correct_position', 'input_modality', 'config_version', 'schema_version',
  'presentation_index', 'replay_count', 'prompt_modality',
] as const satisfies readonly (keyof TrialEvent)[];

const TRIAL_COLUMNS: readonly Column<TrialEvent>[] = TRIAL_FIELDS.map((field) => ({
  header: field === 'event_id' ? 'trial_id' : field,
  value: (trial) => {
    const value = trial[field];
    return Array.isArray(value) ? value.join('|') : value;
  },
}));

export function sessionsCsv(sessions: readonly SessionSummary[]): string {
  return toCsv(SESSION_COLUMNS, sessions);
}

/** Takes the whole log and writes the trials. */
export function trialsCsv(events: readonly LogEvent[]): string {
  return toCsv(TRIAL_COLUMNS, events.filter((event) => event.event_type === 'trial'));
}

export function downloadCsv(fileName: string, csv: string): void {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // The browser starts reading the file after this function returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function toCsv<Row>(columns: readonly Column<Row>[], rows: readonly Row[]): string {
  const lines = [
    columns.map((column) => encodeCell(column.header)),
    ...rows.map((row) => columns.map((column) => encodeCell(column.value(row)))),
  ];
  return BYTE_ORDER_MARK + lines.map((cells) => cells.join(',') + LINE_END).join('');
}

function encodeCell(cell: Cell): string {
  const text = typeof cell === 'string' ? neutralize(cell) : String(cell);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A spreadsheet would run text that starts with one of these as a formula. */
function neutralize(text: string): string {
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

/** The date where the session took place, whatever time zone the file is exported in. */
function localDate(session: SessionSummary): string {
  const localMs = Date.parse(session.started_at) + session.utc_offset_minutes * 60_000;
  return new Date(localMs).toISOString().slice(0, 10);
}

function percentage(accuracy: number | null): string {
  return accuracy === null ? '' : `${Math.round(accuracy * 1000) / 10}%`;
}

function minutes(ms: number): number {
  return Math.round(ms / 6000) / 10;
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no';
}
