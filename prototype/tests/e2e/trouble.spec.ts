import { saveSettings, SessionView, startSession } from './support/app';
import { expectOneWholeSession, readLog, trialsOf } from './support/log';
import { expect, test } from './support/test';

test.describe('with the browser as it is, and nothing faked', () => {
  test.use({ voices: 'real' });

  test('a student without sound can play a full session', async ({ page }) => {
    await page.goto('/');
    await startSession(page, { student: 'S-003' });
    const session = new SessionView(page);
    await session.answerAll(8, ({ right }) => session.choices.nth(right).click());
    await expect(session.finished).toBeVisible();
    const log = await readLog(page);
    expectOneWholeSession(log);
    expect(trialsOf(log).every((trial) => trial.prompt_modality === 'visual')).toBe(true);
  });
});

test.describe('without a voice', () => {
  test.use({ voices: 'no voices' });

  test('prompts are written, and the start screen says so', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/This device has no voice of its own/)).toBeVisible();
    await startSession(page, { type: 'probe' });
    const session = new SessionView(page);
    await session.choices.nth((await session.question()).right).click();
    await session.question();
    await expect(session.replay).toHaveCount(0);
    expect(trialsOf(await readLog(page))[0]?.prompt_modality).toBe('visual');
  });
});

test('a probe continued on a device without a voice has written prompts, and does not count', async ({ page }) => {
  await saveSettings(page, { trials_per_item: 1 });
  await page.goto('/');
  await startSession(page, { type: 'probe' });
  const session = new SessionView(page);
  await session.choices.nth((await session.question()).right).click();
  await session.question();

  await page.addInitScript(() => {
    window.fakeSpeech.mode = 'no voices';
  });
  await page.reload();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/^Tap the letter/)).toBeVisible();
  await session.answerAll(3, ({ right }) => session.choices.nth(right).click());
  await expect(session.finished).toBeVisible();
  expect(trialsOf(await readLog(page)).map((trial) => trial.prompt_modality))
    .toEqual(['audio', 'visual', 'visual', 'visual']);
  await page.goto('/#/sessions');
  await expect(page.getByText(/Goal not met yet: 0 of 3/).first()).toBeVisible();
});

test.describe('with a voice that fails', () => {
  test.use({ voices: 'fails' });

  test('a probe can be finished, but does not count', async ({ page }) => {
    await saveSettings(page, { trials_per_item: 1 });
    await page.goto('/');
    await startSession(page, { type: 'probe' });
    const session = new SessionView(page);
    await session.answerAll(4, ({ right }) => session.choices.nth(right).click());
    await expect(session.finished).toBeVisible();
    expect(trialsOf(await readLog(page)).map((trial) => trial.prompt_modality)).toEqual(Array(4).fill('none'));
    await page.goto('/#/sessions');
    await expect(page.getByRole('row').nth(1)).toContainText('100%');
    await expect(page.getByText(/Goal not met yet: 0 of 3/).first()).toBeVisible();
  });
});

test.describe('with a voice that starts and never reports its end', () => {
  test.use({ voices: 'never ends' });

  test('the choices open anyway, and the teacher is told', async ({ page }) => {
    await page.goto('/');
    await startSession(page);
    const session = new SessionView(page);
    const { right } = await session.question();
    await expect(page.getByText(/The prompt could not be played/)).toBeVisible();
    await session.choices.nth(right).click();
    // The feedback and the next prompt each wait for a voice that never finishes.
    await session.question(20_000);
    expect(trialsOf(await readLog(page))).toHaveLength(1);
  });
});

test('an answer that cannot be saved pauses the session, and is saved later', async ({ page }) => {
  await page.goto('/');
  await startSession(page);
  const session = new SessionView(page);
  const { right } = await session.question();

  await page.evaluate(() => {
    const { add } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('The disk is full.', 'QuotaExceededError');
    };
    Object.assign(window, { freeUpDisk: () => Object.assign(IDBObjectStore.prototype, { add }) });
  });
  await session.choices.nth(right).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('The last answers are not saved yet.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toContainText('Still not saved.');
  expect(trialsOf(await readLog(page))).toHaveLength(0);

  await page.evaluate(() => (window as unknown as { freeUpDisk: () => void }).freeUpDisk());
  await page.getByRole('button', { name: 'Try again' }).click();
  await session.question();
  const log = await readLog(page);
  expect(log.map((event) => event.event_type)).toEqual([
    'session_started', 'trial', 'session_paused', 'session_resumed',
  ]);
  expect(log.map((event) => event.seq)).toEqual([0, 1, 2, 3]);
});
