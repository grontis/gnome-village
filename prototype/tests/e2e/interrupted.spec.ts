import { buildQuestions, type LogEvent } from '@/core';
import { SessionView, startSession } from './support/app';
import { pastSession, storeEvents } from './support/past';
import { expectOneWholeSession, readLog, trialsOf } from './support/log';
import { expect, test } from './support/test';

/** The whole question list, worked out again from what the log says the session started with. */
function questionsOf(log: readonly LogEvent[]) {
  const started = log.find((event) => event.event_type === 'session_started');
  if (!started) throw new Error('The log has no session_started.');
  return buildQuestions(started.config, started.session_type, started.seed);
}

for (const type of ['play', 'probe'] as const) {
  test(`a ${type} session reloaded halfway carries on where it stopped`, async ({ page }) => {
    await page.goto('/');
    await startSession(page, { type });
    const session = new SessionView(page);
    const shown: string[][] = [];

    await session.answerAll(4, async ({ letters, right, wrong }, index) => {
      shown.push(letters);
      if (index === 1 && type === 'play') {
        await session.choices.nth(wrong).click();
        await session.question();
      }
      await session.choices.nth(right).click();
    });
    const before = await session.question();
    const logBefore = await readLog(page);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'A session was not finished' })).toBeVisible();
    await page.getByRole('button', { name: 'Continue' }).click();

    const after = await session.question();
    expect(after).toEqual(before);
    await session.answerAll(4, async ({ letters, right }) => {
      shown.push(letters);
      await session.choices.nth(right).click();
    });
    await expect(session.finished).toBeVisible();

    const log = await readLog(page);
    expectOneWholeSession(log);
    expect(log.slice(0, logBefore.length)).toEqual(logBefore);
    expect(log.map((event) => event.event_type)).toContain('session_resumed');
    expect(new Set(trialsOf(log).map((trial) => trial.presentation_index)).size).toBe(8);

    const questions = questionsOf(log);
    expect(shown).toEqual(questions.map((question) => question.choices));
    for (const trial of trialsOf(log)) {
      const question = questions[trial.presentation_index];
      expect(trial.item_id).toBe(question?.item_id);
      expect(trial.choices_shown).toEqual(question?.choices);
    }

    await page.getByRole('button', { name: 'Back to start' }).click();
    await expect(page.getByRole('heading', { name: 'A session was not finished' })).toBeHidden();
  });
}

test('an answer given just before a reload is not lost or asked again', async ({ page }) => {
  await page.goto('/');
  await startSession(page, { type: 'probe' });
  const session = new SessionView(page);
  const first = await session.question();
  await session.choices.nth(first.right).click();
  await expect.poll(async () => trialsOf(await readLog(page)).length).toBe(1);
  await page.reload();

  await page.getByRole('button', { name: 'Continue' }).click();
  await session.question();
  expect(await session.choices.allInnerTexts()).toEqual([...questionsOf(await readLog(page))[1]!.choices]);
});

test('a baseline interrupted before the app was updated carries on with its own length', async ({ page }) => {
  await page.goto('/');
  // In version 1 a baseline asked the same questions as a probe, and the log had neither of the two
  // settings that are taken out here.
  const events = pastSession({ type: 'probe', at: '2026-12-01T16:00:00.000Z', answers: [true, true] })
    .map((event) => ({ ...structuredClone(event), schema_version: 1, session_type: 'baseline' }));
  for (const event of events) {
    if (event.event_type !== 'session_started') continue;
    Reflect.deleteProperty(event.config, 'baseline');
    Reflect.deleteProperty(event.config.play, 'show_letter');
  }
  await storeEvents(page, events);
  await page.getByRole('button', { name: 'Continue' }).click();
  const session = new SessionView(page);
  await session.answerAll(6, ({ right }) => session.choices.nth(right).click());
  await expect(session.finished).toBeVisible();
  await page.getByRole('button', { name: 'Back to start' }).click();
  await page.getByRole('link', { name: 'Sessions' }).click();
  await expect(page.getByRole('img', { name: /Baseline: 100%/ })).toBeVisible();
});

test('an interrupted session can be stopped instead', async ({ page }) => {
  await page.goto('/');
  await startSession(page);
  await new SessionView(page).question();
  await page.reload();
  // A double click asks, and does not also answer.
  await page.getByRole('button', { name: 'Stop this session' }).dblclick();
  await expect(page.getByRole('dialog', { name: 'Stop this session?' })).toBeVisible();
  expect((await readLog(page)).map((event) => event.event_type)).toEqual(['session_started']);
  await page.getByRole('button', { name: 'Stop the session' }).click();
  await expect(page.getByText(/^Stopped: S-001, Play, /)).toBeFocused();
  await expect(page.getByRole('heading', { name: 'A session was not finished' })).toBeHidden();
  expect((await readLog(page)).at(-1)).toMatchObject({ event_type: 'session_ended', reason: 'stopped' });
});

test('hiding the page pauses the session', async ({ page }) => {
  await page.goto('/');
  await startSession(page, { type: 'probe' });
  await new SessionView(page).question();
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await expect.poll(async () => (await readLog(page)).at(-1)?.event_type).toBe('session_paused');
});

test('pausing hides the question, and ending asks first', async ({ page }) => {
  await page.goto('/');
  await startSession(page);
  const session = new SessionView(page);
  const { target } = await session.question();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeFocused();
  await expect(session.choices).toHaveCount(0);

  await page.getByRole('button', { name: 'Resume' }).click();
  expect((await session.question()).target).toBe(target);
  await session.pause.click();
  await page.getByRole('button', { name: 'End session' }).click();
  await expect(page.getByRole('heading', { name: 'End this session?' })).toBeFocused();
  await page.getByRole('button', { name: 'End session' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you for playing.' })).toBeVisible();
  expect((await readLog(page)).at(-1)).toMatchObject({ event_type: 'session_ended', reason: 'stopped' });
});
