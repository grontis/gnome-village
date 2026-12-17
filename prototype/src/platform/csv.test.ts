// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '@/core';
import { trialSchema } from '@/core/schema';
import { downloadCsv, sessionsCsv, trialsCsv } from './csv';
import { SESSION_A, startedEvent, trialEvent } from './test-events';

function summary(changes: Partial<SessionSummary> = {}): SessionSummary {
  return {
    session_id: SESSION_A,
    student_code: 'S-001',
    session_type: 'probe',
    goal_id: 'g-001',
    skill_id: 'letter-recognition-uppercase',
    config: startedEvent().config,
    config_version: 'cfg-12e4567',
    started_at: '2026-12-16T15:04:05.678Z',
    utc_offset_minutes: -420,
    questions_answered: 8,
    correct: 7,
    accuracy: 0.875,
    status: 'completed',
    void_reason: null,
    active_ms: 95_000,
    all_audio: true,
    ...changes,
  };
}

/** The cells under one header, for files without quoted cells. */
function column(csv: string, header: string): (string | undefined)[] {
  const [headers, ...rows] = csv.slice(1).trimEnd().split('\r\n').map((line) => line.split(','));
  const index = headers!.indexOf(header);
  expect(index).toBeGreaterThanOrEqual(0);
  return rows.map((row) => row[index]);
}

describe('sessionsCsv', () => {
  it('writes the whole file as the spec lays it out', () => {
    expect(sessionsCsv([summary()])).toBe(
      '﻿Student code,Date,Session type,Goal,Questions answered,Number correct,Accuracy,Active minutes,Completed,Voided,' +
        'Configuration version,Session ID\r\n' +
        `S-001,2026-12-16,probe,g-001,8,7,87.5%,1.6,yes,no,cfg-12e4567,${SESSION_A}\r\n`,
    );
  });

  it('gives accuracy with one decimal at most, and blank when nothing was answered', () => {
    const csv = sessionsCsv([1, 2 / 3, 0, null].map((accuracy) => summary({ accuracy })));
    expect(column(csv, 'Accuracy')).toEqual(['100%', '66.7%', '0%', '']);
  });

  it('uses the local date of the session', () => {
    const csv = sessionsCsv([
      summary({ started_at: '2026-12-17T03:30:00.000Z', utc_offset_minutes: -420 }),
      summary({ started_at: '2026-12-31T20:00:00.000Z', utc_offset_minutes: 330 }),
    ]);
    expect(column(csv, 'Date')).toEqual(['2026-12-16', '2027-01-01']);
  });

  it('marks stopped, unfinished and voided sessions', () => {
    const csv = sessionsCsv([
      summary({ status: 'stopped' }),
      summary({ status: 'open' }),
      summary({ void_reason: 'helped' }),
    ]);
    expect(column(csv, 'Completed')).toEqual(['no', 'no', 'yes']);
    expect(column(csv, 'Voided')).toEqual(['no', 'no', 'yes']);
  });
});

describe('trialsCsv', () => {
  it('writes trials only, with every field in the documented order', () => {
    const trial = trialEvent(1);
    expect(trialsCsv([startedEvent(), trial])).toBe(
      '﻿trial_id,student_code,session_id,session_type,skill_id,item_id,choices_shown,response,correct,' +
        'prompt_level,retry_count,response_ms,timestamp,app_version,seq,correct_position,input_modality,' +
        'config_version,schema_version,presentation_index,replay_count,prompt_modality\r\n' +
        `${trial.event_id},S-001,${SESSION_A},probe,letter-recognition-uppercase,B,A|B|C,C,false,` +
        '2,3,2345,2026-12-16T15:04:05.678Z,0.1.0,1,1,touch,cfg-12e4567,2,4,5,audio\r\n',
    );
  });

  it('leaves out no field of the trial event', () => {
    const headers = trialsCsv([]).slice(1).trimEnd().split(',');
    const fields = Object.keys(trialSchema.shape)
      .filter((field) => field !== 'event_type')
      .map((field) => (field === 'event_id' ? 'trial_id' : field));
    expect(headers.sort()).toEqual(fields.sort());
  });

  it.each(['=', '+', '-', '@'])('stops a cell that begins with %s from running as a formula', (sign) => {
    const csv = trialsCsv([trialEvent(1, { response: `${sign}1` })]);
    expect(column(csv, 'response')).toEqual([`'${sign}1`]);
  });

  it('leaves real numbers alone', () => {
    const csv = trialsCsv([trialEvent(1, { response_ms: -5 })]);
    expect(column(csv, 'response_ms')).toEqual(['-5']);
  });

  it('quotes commas, quotes and line breaks', () => {
    const csv = trialsCsv([trialEvent(1, { item_id: 'a,b', response: 'say "B"', app_version: '1\r\n2' })]);
    expect(csv).toContain(',"a,b",');
    expect(csv).toContain(',"say ""B""",');
    expect(csv).toContain(',"1\r\n2",');
  });
});

describe('downloadCsv', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the text under the file name, then cleans up', async () => {
    vi.useFakeTimers();
    const blobs: Blob[] = [];
    const revokeObjectURL = vi.fn();
    Object.assign(URL, {
      createObjectURL: (blob: Blob) => {
        blobs.push(blob);
        return 'blob:test';
      },
      revokeObjectURL,
    });
    const clicked: { href: string; download: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });

    downloadCsv('sessions.csv', 'a,b\r\n');

    expect(clicked).toEqual([{ href: 'blob:test', download: 'sessions.csv' }]);
    expect(blobs[0]!.size).toBe(5);
    expect(document.querySelector('a')).toBeNull();
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:test');
  });
});
