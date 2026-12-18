import type { Page } from '@playwright/test';
import type { SessionType } from '@/core';
import { saveSettings, SessionView, startSession, tabTo } from './support/app';
import { phrases } from './support/content';
import { expectOneWholeSession, readLog, trialsOf } from './support/log';
import { expect, test } from './support/test';

const QUESTIONS = 8;

/** The start screen, the session and the Sessions screen, with nothing but a keyboard. */
async function startByKeyboard(page: Page, downToStudent: number, upToType: number): Promise<void> {
  await page.goto('/');
  await tabTo(page.getByRole('radio', { name: 'S-001', exact: true }));
  for (let i = 0; i < downToStudent; i += 1) await page.keyboard.press('ArrowDown');
  await tabTo(page.getByRole('radio', { name: 'Play', exact: true }));
  for (let i = 0; i < upToType; i += 1) await page.keyboard.press('ArrowUp');
  await tabTo(page.getByRole('button', { name: 'Start', exact: true }));
  await page.keyboard.press('Enter');
}

async function goToSessionsByKeyboard(page: Page): Promise<void> {
  await tabTo(page.getByRole('button', { name: 'Back to start' }));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Start a session' })).toBeFocused();
  await tabTo(page.getByRole('link', { name: 'Sessions' }), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Sessions', exact: true })).toBeFocused();
}

const SESSIONS: { type: SessionType; name: string; upToType: number }[] = [
  { type: 'play', name: 'Play', upToType: 0 },
  { type: 'probe', name: 'Probe', upToType: 1 },
  { type: 'baseline', name: 'Baseline', upToType: 2 },
];

for (const { type, name, upToType } of SESSIONS) {
  test(`a full ${type} session by keyboard alone`, async ({ page }) => {
    // As long as a probe, where the real one would take some minutes.
    await saveSettings(page, { baseline_trials_per_item: 2 });
    const session = new SessionView(page);
    session.pressMove = async (move) => {
      await expect(page.getByRole('group', { name: phrases.choose_move })).toBeFocused();
      await tabTo(move);
      await page.keyboard.press('Enter');
    };
    await startByKeyboard(page, 0, upToType);

    await session.answerAll(QUESTIONS, async ({ right, wrong }, index) => {
      // A stray key press must not answer, so focus is on the group and not on a choice.
      await expect(page.getByRole('group', { name: 'Choices' })).toBeFocused();
      const key = index % 2 ? 'Space' : 'Enter';
      if (index === 2) {
        await tabTo(session.choices.nth(wrong));
        await page.keyboard.press(key);
        if (type !== 'play') return;
        await session.question();
      }
      await tabTo(session.choices.nth(right));
      await page.keyboard.press(key);
    });
    await session.end();
    await expect(session.finished).toBeFocused();

    const log = await readLog(page);
    expectOneWholeSession(log);
    const trials = trialsOf(log);
    expect(log[0]?.session_type).toBe(type);
    expect(new Set(trials.map((trial) => trial.input_modality))).toEqual(new Set(['keyboard']));
    expect(new Set(trials.map((trial) => trial.presentation_index)).size).toBe(QUESTIONS);
    expect(trials.filter((trial) => !trial.correct)).toHaveLength(1);
    expect(trials).toHaveLength(type === 'play' ? QUESTIONS + 1 : QUESTIONS);

    await goToSessionsByKeyboard(page);
    const row = page.getByRole('row').nth(1);
    await expect(row).toContainText(`S-001${name}`);
    await expect(row).toContainText('87.5%');
    await expect(row).toContainText('Finished');
  });
}

test('a full session with a switch, which goes on only when Next is pressed', async ({ page }) => {
  const session = new SessionView(page);
  // S-002's profile ignores a press within 600 ms of the one before.
  const pressWhenAllowed = async () => {
    await page.waitForTimeout(650);
    await page.keyboard.press('Space');
  };
  session.pressMove = async (move) => {
    await expect(session.moves).toHaveCount(2);
    await tabTo(move);
    await pressWhenAllowed();
  };
  await startByKeyboard(page, 1, 0);

  await session.answerAll(QUESTIONS, async ({ right }, index) => {
    await tabTo(session.choices.nth(right));
    await pressWhenAllowed();
    // Choosing a move is what goes on then, so it costs no extra press.
    if ([1, 4, 7].includes(index)) return;
    await expect(session.next).toBeFocused();
    await pressWhenAllowed();
  });
  await session.end();

  const log = await readLog(page);
  expectOneWholeSession(log);
  expect(trialsOf(log).map((trial) => trial.input_modality)).toEqual(Array(QUESTIONS).fill('switch'));
  expect(trialsOf(log).every((trial) => trial.choices_shown.length === 2)).toBe(true);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a full session by touch', async ({ page }) => {
    await page.goto('/');
    await startSession(page);
    const session = new SessionView(page);
    session.pressMove = (move) => move.tap();

    await session.answerAll(QUESTIONS, async ({ right, wrong }, index) => {
      if (index === 0) {
        await session.choices.nth(wrong).tap();
        await session.question();
      }
      await session.choices.nth(right).tap();
    });
    await session.end();

    const log = await readLog(page);
    expectOneWholeSession(log);
    expect(trialsOf(log)).toHaveLength(QUESTIONS + 1);
    expect(new Set(trialsOf(log).map((trial) => trial.input_modality))).toEqual(new Set(['touch']));
  });
});

test('a move is still there to choose after a pause and after a reload', async ({ page }) => {
  await page.goto('/');
  await startSession(page);
  const session = new SessionView(page);
  await session.answerAll(2, ({ right }) => session.choices.nth(right).click());
  await expect(session.moves).toHaveCount(3);
  await session.pause.click();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(session.moves).toHaveCount(3);
  const log = await readLog(page);
  await session.question();
  expect(await readLog(page)).toEqual(log);

  await session.answerAll(3, ({ right }) => session.choices.nth(right).click());
  await expect(session.moves).toHaveCount(3);
  await page.reload();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(session.moves).toHaveCount(3);
});

test('moves happen by themselves when the settings say so', async ({ page }) => {
  await saveSettings(page, { choose_move: false, questions_per_session: 4 });
  await page.goto('/');
  await startSession(page);
  const session = new SessionView(page);
  session.pressMove = () => Promise.reject(new Error('There should be no move to choose.'));
  await session.answerAll(4, ({ right }) => session.choices.nth(right).click());
  await session.end();
});

test('a double tap answers one question once', async ({ page }) => {
  await page.goto('/');
  await startSession(page, { type: 'probe' });
  const session = new SessionView(page);
  const { right } = await session.question();
  await session.choices.nth(right).dblclick();
  await expect(page.getByText(phrases.neutral)).toBeVisible();
  await session.question();
  expect(trialsOf(await readLog(page))).toHaveLength(1);
  expect(trialsOf(await readLog(page))[0]?.input_modality).toBe('mouse');
});
