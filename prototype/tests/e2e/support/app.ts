import type { Locator, Page } from '@playwright/test';
import type { Overrides, SessionType } from '@/core';
import { AFTER_REPEAT_GUARD_MS, content, phrases } from './content';
import { expect } from './test';

const TYPE_NAMES: Record<SessionType, string> = { baseline: 'Baseline', probe: 'Probe', play: 'Play' };

export interface Setup {
  student?: string;
  type?: SessionType;
}

/** As if these had been saved in the settings panel earlier. */
export async function saveSettings(page: Page, overrides: Overrides): Promise<void> {
  await page.addInitScript(
    (value) => localStorage.setItem('gnome-village:overrides', value),
    JSON.stringify(overrides),
  );
}

export async function startSession(page: Page, { student = 'S-001', type = 'play' }: Setup = {}): Promise<void> {
  await page.getByRole('radio', { name: student, exact: true }).check();
  await page.getByRole('radio', { name: TYPE_NAMES[type], exact: true }).check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
}

export interface OpenQuestion {
  letters: string[];
  target: string;
  /** Where the right answer is. */
  right: number;
  /** Where one of the wrong answers is. */
  wrong: number;
}

/** What a student sees and hears while a session is running. */
export class SessionView {
  readonly choices: Locator;
  readonly replay: Locator;
  readonly next: Locator;
  readonly pause: Locator;
  readonly finished: Locator;
  /** The moves the gnome can make, while there is one to choose. */
  readonly moves: Locator;
  /** How this test chooses a move. */
  pressMove = (move: Locator): Promise<void> => move.click();

  constructor(readonly page: Page) {
    this.choices = page.getByRole('button', { name: /^Choice \d$/ });
    this.replay = page.getByRole('button', { name: 'Hear it again' });
    this.next = page.getByRole('button', { name: 'Next', exact: true });
    this.pause = page.getByRole('button', { name: 'Pause' });
    this.finished = page.getByRole('heading', { name: phrases.finished });
    this.moves = page.getByRole('group', { name: phrases.choose_move })
      .getByRole('button').and(page.locator(':not([aria-disabled])'));
  }

  /** Makes the hero's move if one is due, and waits for what comes after it. */
  private async moveThen(next: Locator, timeout: number): Promise<void> {
    await expect(next.or(this.moves.first())).toBeVisible({ timeout });
    if (!(await this.moves.count())) return;
    await this.page.waitForTimeout(AFTER_REPEAT_GUARD_MS);
    await this.pressMove(this.moves.first());
    await expect(next).toBeVisible({ timeout });
  }

  /** The end of a finished session, after the last move if the student chooses it. */
  async end(): Promise<void> {
    await this.moveThen(this.finished, 10_000);
  }

  /** Waits until an answer counts, making a move first if one is due, and works out the right one from the prompt, as a student would. */
  async question(timeout = 10_000): Promise<OpenQuestion> {
    await this.moveThen(this.choices.and(this.page.locator(':not([aria-disabled])')).first(), timeout);
    await this.page.waitForTimeout(AFTER_REPEAT_GUARD_MS);
    const letters = await this.choices.allInnerTexts();
    const target = await this.promptedLetter();
    const right = letters.indexOf(target);
    expect(right, `"${target}" is one of ${letters.join(', ')}`).toBeGreaterThanOrEqual(0);
    return { letters, target, right, wrong: right === 0 ? 1 : 0 };
  }

  /** Answers the rest of the session with whatever way of choosing the test uses. */
  async answerAll(count: number, choose: (question: OpenQuestion, index: number) => Promise<void>): Promise<void> {
    for (let index = 0; index < count; index += 1) await choose(await this.question(), index);
  }

  private async promptedLetter(): Promise<string> {
    const written = this.page.getByText(/^Tap the letter \S+$/);
    if (await written.count()) return (await written.innerText()).replace('Tap the letter ', '');
    const spoken = await this.page.evaluate(() => window.fakeSpeech.spoken);
    const items = content.skills.flatMap((skill) => skill.items);
    return spoken.map((text) => items.find((item) => item.spoken === text)?.label).findLast(Boolean) ?? 'no prompt';
  }
}

/** Presses Tab until the element has the focus, as someone without a mouse would. */
export async function tabTo(target: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab'): Promise<void> {
  const hasFocus = () => target.evaluate((element) => element === document.activeElement);
  for (let presses = 0; presses < 60; presses += 1) {
    if (await hasFocus()) return;
    await target.page().keyboard.press(key);
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}
