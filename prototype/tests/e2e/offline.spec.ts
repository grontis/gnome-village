import type { SessionType } from '@/core';
import { saveSettings, SessionView, startSession } from './support/app';
import { readLog, trialsOf } from './support/log';
import { expect, test } from './support/test';

test.skip(process.env.E2E_SERVER === 'dev', 'Only the production build works offline.');

test('after one visit, every kind of session works with the network off', async ({ page, context }) => {
  test.setTimeout(120_000);
  await saveSettings(page, { baseline_trials_per_item: 2 });
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.reload();

  for (const type of ['play', 'probe', 'baseline'] satisfies SessionType[]) {
    await startSession(page, { type });
    const session = new SessionView(page);
    await session.question();
    const brokenPictures = await page.locator('img').evaluateAll((images) =>
      (images as HTMLImageElement[]).filter((image) => image.naturalWidth === 0).map((image) => image.src));
    expect(brokenPictures).toEqual([]);
    expect(await page.evaluate(() => document.fonts.check('700 100px Andika', 'A'))).toBe(true);

    await session.answerAll(8, ({ right }) => session.choices.nth(right).click());
    await expect(session.finished).toBeVisible();
    await page.getByRole('button', { name: 'Back to start' }).click();
  }

  const log = await readLog(page);
  expect(trialsOf(log)).toHaveLength(24);
  expect(log.filter((event) => event.event_type === 'session_ended')).toHaveLength(3);
});
