import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { summarizeSessions } from '@/core';
import { saveSettings, SessionView, startSession } from './support/app';
import { readLog, trialsOf } from './support/log';
import { expect, test } from './support/test';

test('changed settings show up in the next session, and a reset takes them back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Settings' }).click();
  const letters = page.getByRole('group', { name: 'Letters' });
  for (const letter of ['A', 'B', 'Q', 'R']) await letters.getByRole('checkbox', { name: letter }).click();
  await page.getByRole('radio', { name: '2', exact: true }).check();
  await page.getByLabel('Questions in a play session').fill('4');
  await page.getByLabel('Seconds before the next question').fill('0.5');
  await page.getByRole('radio', { name: 'Standard' }).check();
  await page.getByRole('radio', { name: 'Plain' }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved. The changes apply to the next session.')).toBeVisible();
  // Kept after a reload, and not only in memory.
  await page.reload();
  await page.getByRole('link', { name: 'Start' }).click();
  await startSession(page);

  const session = new SessionView(page);
  await session.question();
  await expect(session.choices).toHaveCount(2);
  await expect(page.getByRole('progressbar', { name: 'Progress' })).toBeVisible();
  expect((await session.choices.first().boundingBox())?.width).toBeLessThan(200);
  const asked = new Set<string>();
  await session.answerAll(4, async ({ target, right }) => {
    asked.add(target);
    await session.choices.nth(right).click();
  });
  await expect(session.finished).toBeVisible();
  expect([...asked].sort()).toEqual(['C', 'D', 'Q', 'R']);
  expect((await readLog(page))[0]?.config_version).toMatch(/^custom-/);

  await page.getByRole('button', { name: 'Back to start' }).click();
  await page.getByRole('link', { name: 'See the settings' }).click();
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await page.getByRole('link', { name: 'Start' }).click();
  await startSession(page);
  await session.question();
  await expect(session.choices).toHaveCount(3);
  await expect(page.getByText('None of the 4 lanterns are lit yet.')).toBeAttached();
  expect((await readLog(page)).at(-1)?.config_version).toMatch(/^cfg-/);
});

test('a baseline shortened for the day still counts after a reset', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByLabel('Times to ask each letter in the baseline').fill('1');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('link', { name: 'Start' }).click();
  await startSession(page, { type: 'baseline' });
  const session = new SessionView(page);
  await session.answerAll(4, ({ right }) => session.choices.nth(right).click());
  await expect(session.finished).toBeVisible();
  await page.getByRole('button', { name: 'Back to start' }).click();
  await page.getByRole('link', { name: 'See the settings' }).click();
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await page.getByRole('link', { name: 'Sessions' }).click();
  await expect(page.getByRole('img', { name: /Baseline: 100%/ })).toBeVisible();
});

test('the panel refuses fewer letters than choices', async ({ page }) => {
  await page.goto('/#/settings');
  const letters = page.getByRole('group', { name: 'Letters' });
  for (const letter of ['A', 'B']) await letters.getByRole('checkbox', { name: letter }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/There are too few letters for 3 choices/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('gnome-village:overrides'))).toBeNull();
});

async function download(page: Page, button: string): Promise<{ name: string; text: string }> {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button }).click(),
  ]);
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') };
}

/** A strict reader for what we write: quoted cells, CRLF line ends and a byte order mark for Excel. */
function parseCsv(text: string): Record<string, string>[] {
  expect(text.startsWith('\uFEFF')).toBe(true);
  expect(text.endsWith('\r\n')).toBe(true);
  const [header = [], ...rows] = text.slice(1, -2).split('\r\n').map((line) =>
    [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^",]*))/g)].map(([, quoted, plain]) =>
      quoted?.replaceAll('""', '"') ?? plain ?? ''));
  return rows.map((cells) => {
    expect(cells).toHaveLength(header.length);
    return Object.fromEntries(header.map((name, index) => [name, cells[index] ?? '']));
  });
}

test('both CSV files hold what is in the log', async ({ page }) => {
  await saveSettings(page, { pause_ms: 500, questions_per_session: 4 });
  await page.goto('/');
  const session = new SessionView(page);
  await startSession(page);
  await session.answerAll(4, async ({ right, wrong }, index) => {
    if (index === 0) {
      await session.choices.nth(wrong).click();
      await session.question();
    }
    await session.choices.nth(right).click();
  });
  await expect(session.finished).toBeVisible();
  await page.getByRole('button', { name: 'Back to start' }).click();
  await startSession(page, { type: 'probe', student: 'S-003' });
  await session.choices.nth((await session.question()).right).click();
  await session.question();
  await session.pause.click();
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('button', { name: 'Back to start' }).click();
  await page.getByRole('link', { name: 'Sessions' }).click();

  const log = await readLog(page);
  const sessionsFile = await download(page, 'Export sessions.csv');
  expect(sessionsFile.name).toBe('sessions.csv');
  const sessions = parseCsv(sessionsFile.text);
  expect(sessions).toHaveLength(2);
  expect(sessions[0]).toMatchObject({
    'Student code': 'S-001',
    'Session type': 'play',
    Goal: 'g-001',
    'Questions answered': '4',
    'Number correct': '3',
    Accuracy: '75%',
    Completed: 'yes',
    Voided: 'no',
    'Configuration version': log[0]?.config_version,
  });
  expect(Number(sessions[0]?.['Active minutes'])).toBeCloseTo((summarizeSessions(log)[0]?.active_ms ?? 0) / 60_000, 1);
  expect(sessions[0]?.Date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(sessions[1]).toMatchObject({ 'Student code': 'S-003', Completed: 'no', 'Questions answered': '1' });
  expect(summarizeSessions(log).map((summary) => summary.session_id)).toEqual(sessions.map((row) => row['Session ID']));

  const trialsFile = await download(page, 'Export trials.csv');
  expect(trialsFile.name).toBe('trials.csv');
  const rows = new Map(parseCsv(trialsFile.text).map((row) => [row.trial_id, row]));
  const trials = trialsOf(log);
  expect(trials).toHaveLength(6);
  expect(rows.size).toBe(6);
  for (const { event_id, event_type, choices_shown, ...fields } of trials) {
    expect(event_type).toBe('trial');
    expect(rows.get(event_id)).toEqual({
      trial_id: event_id,
      choices_shown: choices_shown.join('|'),
      ...Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, String(value)])),
    });
  }
  expect(trials.at(-1)?.prompt_modality).toBe('visual');
});

test('"Delete all data" clears the log, but not by holding a key', async ({ page }) => {
  await page.goto('/');
  await startSession(page);
  await new SessionView(page).question();
  await page.goto('/#/sessions');
  await page.getByRole('button', { name: 'Delete all data' }).focus();
  await page.keyboard.down('Enter');
  await expect(page.getByRole('heading', { name: 'Delete all data?' })).toBeFocused();
  // Pressing a key that is already down repeats it, as a real keyboard does.
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await readLog(page)).toHaveLength(1);
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByText('All sessions and answers are deleted. Your settings are kept.')).toBeFocused();
  expect(await readLog(page)).toEqual([]);
  await page.reload();
  await expect(page.getByText('No sessions yet. They appear here once one has started.')).toBeVisible();
});
