import type { Page } from '@playwright/test';
import { SessionView, startSession } from './support/app';
import { AFTER_REPEAT_GUARD_MS } from './support/content';
import { readLog, trialsOf } from './support/log';
import { expect, test } from './support/test';

/** Presses the first choice ten times a second, whatever the session is doing. Returns a stop function. */
async function keepTapping(page: Page): Promise<() => Promise<void>> {
  const timer = await page.evaluate(() =>
    window.setInterval(() => document.querySelector<HTMLElement>('[aria-label="Choice 1"]')?.click(), 100));
  return () => page.evaluate((id) => window.clearInterval(id), timer);
}

for (const student of ['S-001', 'S-003']) {
  test(`${student} tapping one spot without a break answers once, and Pause still works`, async ({ page }) => {
    await page.goto('/');
    await startSession(page, { type: 'probe', student });
    const session = new SessionView(page);
    await session.question();
    const stop = await keepTapping(page);
    // Time for two more questions.
    await page.waitForTimeout(5000);
    expect(trialsOf(await readLog(page))).toHaveLength(1);

    await session.pause.click();
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
    await stop();
    await page.getByRole('button', { name: 'Resume' }).click();
    await session.choices.nth((await session.question()).right).click();
    await expect.poll(async () => trialsOf(await readLog(page)).length).toBe(2);
  });
}

test('a double tap on Resume does not answer the question underneath', async ({ page }) => {
  await page.goto('/');
  await startSession(page, { type: 'probe', student: 'S-003' });
  const session = new SessionView(page);
  await session.question();
  await session.pause.click();
  // As long as any real pause, so that nothing is left over from the tap on Pause.
  await page.waitForTimeout(AFTER_REPEAT_GUARD_MS);
  const box = await page.getByRole('button', { name: 'Resume' }).boundingBox();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  await page.mouse.click(x, y);
  // The second tap lands on a choice, which is open by then because the prompt is written.
  await page.waitForTimeout(100);
  await expect(session.choices.first()).not.toHaveAttribute('aria-disabled');
  const isOnChoice = await page.evaluate(([left, top]) =>
    document.elementFromPoint(left!, top!)?.closest('[aria-label^="Choice "]') !== null, [x, y]);
  expect(isOnChoice).toBe(true);
  await page.mouse.click(x, y);
  await session.question();
  expect(trialsOf(await readLog(page))).toEqual([]);
});
