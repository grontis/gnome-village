import type { Page } from '@playwright/test';
import { saveSettings, SessionView, startSession } from './support/app';
import { phrases } from './support/content';
import { readLog, trialsOf } from './support/log';
import { expect, test } from './support/test';

/**
 * The page after an answer, as it would be if another choice had been picked:
 * the chosen button is made the same as the others. What is left over may not
 * depend on whether the answer was right.
 */
async function pageWithoutTheChoice(page: Page, chosen: number): Promise<{ markup: string; mark: string[] }> {
  return page.evaluate((index) => {
    const copy = document.documentElement.cloneNode(true) as HTMLElement;
    const buttons = [...copy.querySelectorAll<HTMLElement>('[aria-label^="Choice "]')];
    const button = buttons[index]!;
    const other = buttons.find((candidate) => candidate !== button)!;
    const mark = [...button.classList].filter((name) => !other.classList.contains(name));
    button.className = other.className;
    return { markup: copy.outerHTML, mark };
  }, chosen);
}

test('a probe looks and sounds the same after a right and a wrong answer', async ({ page }) => {
  await saveSettings(page, { trials_per_item: 1 });
  await page.goto('/');

  async function runProbe(answer: 'right' | 'wrong') {
    await startSession(page, { type: 'probe' });
    const session = new SessionView(page);
    const spokenBefore = await page.evaluate(() => window.fakeSpeech.spoken.length);
    const seen: { markup: string; mark: string[] }[] = [];
    await session.answerAll(4, async (question) => {
      await session.choices.nth(question[answer]).click();
      await expect(page.getByText(phrases.neutral)).toBeVisible();
      seen.push(await pageWithoutTheChoice(page, question[answer]));
    });
    await expect(session.finished).toBeVisible();
    const finished = await page.locator('main').innerHTML();
    const spoken = await page.evaluate((from) => window.fakeSpeech.spoken.slice(from), spokenBefore);
    await page.getByRole('button', { name: 'Back to start' }).click();
    return { seen, finished, spoken };
  }

  const right = await runProbe('right');
  const wrong = await runProbe('wrong');
  expect(wrong).toEqual(right);
  expect(right.seen[0]?.mark).toHaveLength(1);

  const trials = trialsOf(await readLog(page));
  expect(trials.map((trial) => trial.correct)).toEqual([true, true, true, true, false, false, false, false]);
});

test('three passing probes meet the goal, and voiding one takes that back', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  const session = new SessionView(page);
  for (let probe = 0; probe < 3; probe += 1) {
    await startSession(page, { type: 'probe' });
    // Seven of eight is 87.5%, above the 80% that a probe needs.
    await session.answerAll(8, ({ right, wrong }, index) => session.choices.nth(index === probe ? wrong : right).click());
    await expect(session.finished).toBeVisible();
    await page.getByRole('button', { name: 'Back to start' }).click();
  }

  await page.getByRole('link', { name: 'Sessions' }).click();
  await expect(page.getByText('Goal met: 3 probes in a row at 80% or better')).toBeVisible();
  await page.getByRole('button', { name: /^Void S-001/ }).first().click();
  await page.getByRole('radio', { name: 'Someone helped the student' }).check();
  await page.getByRole('button', { name: 'Void the session' }).click();
  await expect(page.getByText('Goal not met yet: 2 of 3 probes in a row at 80% or better').first()).toBeVisible();
  await expect(page.getByText('Voided: student was helped')).toBeVisible();
});

test('play shows the letter as well as saying it, and a probe only says it', async ({ page }) => {
  await page.goto('/');
  const session = new SessionView(page);
  for (const type of ['play', 'probe'] as const) {
    await startSession(page, { type });
    const { target, right } = await session.question();
    await expect(page.getByText(`Tap the letter ${target}`)).toHaveCount(type === 'play' ? 1 : 0);
    await expect(session.replay).toBeVisible();
    await session.choices.nth(right).click();
    await session.question();
    await session.pause.click();
    await page.getByRole('button', { name: 'End session' }).click();
    await page.getByRole('button', { name: 'End session' }).click();
    await page.getByRole('button', { name: 'Back to start' }).click();
  }
  expect(trialsOf(await readLog(page)).map((trial) => trial.prompt_modality)).toEqual(['both', 'audio']);
});

test('play gives a spoken hint, then a highlight, and lights a lantern', async ({ page }) => {
  await saveSettings(page, { light_after: 1 });
  await page.goto('/');
  await startSession(page);
  const session = new SessionView(page);
  const hint = () => session.choices.evaluateAll((buttons) =>
    buttons.map((button) => button.getAttribute('aria-describedby') !== null));

  const { right, wrong } = await session.question();
  await session.choices.nth(wrong).click();
  await expect(page.getByText(phrases.try_again)).toBeVisible();
  await session.question();
  expect(await hint()).not.toContain(true);
  await session.choices.nth(wrong).click();
  await session.question();
  expect((await hint()).indexOf(true)).toBe(right);
  await session.choices.nth(right).click();

  const second = await session.question();
  await expect(page.getByText('None of the 4 lanterns are lit yet.')).toBeAttached();
  await session.replay.click();
  await session.question();
  await session.choices.nth(second.right).click();
  await expect(page.getByText(`1 of 4 lanterns lit: ${second.target}.`)).toBeAttached();

  const trials = trialsOf(await readLog(page));
  expect(trials.map((trial) => [trial.prompt_level, trial.retry_count, trial.replay_count])).toEqual([
    [0, 0, 0], [1, 1, 0], [2, 2, 0], [0, 0, 1],
  ]);
});
