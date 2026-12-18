import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { saveSettings, SessionView, startSession } from './support/app';
import { AFTER_REPEAT_GUARD_MS, content, phrases } from './support/content';
import { addPastSessions } from './support/past';
import { expect, test } from './support/test';

/*
 * Every screen and state: checked with axe, checked for scrolling where the spec
 * forbids it, and saved as pictures in test-results/screens to look through.
 */

const LANDSCAPE = { width: 1366, height: 768 };
const SMALL = { width: 1024, height: 600 };
const PORTRAIT = { width: 600, height: 1024 };

async function savePicture(page: Page, name: string, { width, height }: typeof LANDSCAPE, fullPage: boolean) {
  const path = `test-results/screens/${name}-${width}x${height}.png`;
  // The settings bar sticks to the bottom of the window, which in a full-page picture is the middle.
  const setBarPosition = (position: string) => page.evaluate((value) => {
    const bar = document.querySelector<HTMLElement>('form > div:last-child');
    if (bar) bar.style.position = value;
  }, position);
  if (fullPage) await setBarPosition('static');
  await page.screenshot({ path, fullPage });
  if (fullPage) await setBarPosition('');
}

/** Colors are only right once fades have finished. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => Promise.all([
    document.fonts.ready,
    ...document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
  ]).then(() => undefined));
}

async function expectAccessible(page: Page): Promise<void> {
  await settle(page);
  const { violations } = await new AxeBuilder({ page })
    // Two rules that axe leaves off by default. Nothing is switched off: axe cannot see the spec's two
    // known deviations, because the letters on the choices are hidden from assistive technology.
    .options({ rules: { 'target-size': { enabled: true }, 'label-content-name-mismatch': { enabled: true } } })
    .analyze();
  expect(violations.map(({ id, nodes }) => ({ id, where: nodes.map((node) => node.html) }))).toEqual([]);
}

/** A screen for the teacher, which may scroll down but never sideways. */
async function checkScreen(page: Page, name: string, { fullPage = true } = {}): Promise<void> {
  await expectAccessible(page);
  for (const size of [LANDSCAPE, SMALL]) {
    await page.setViewportSize(size);
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${name} at ${size.width} px wide`).toBeLessThanOrEqual(0);
    await savePicture(page, name, size, fullPage);
  }
}

/** Whatever could scroll but must not, and buttons that are cut off or covered. */
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    for (const element of [document.documentElement, ...document.querySelectorAll('body, body *')]) {
      const isPage = element === document.documentElement;
      const { overflowX, overflowY } = getComputedStyle(element);
      const canScroll = (overflow: string) => isPage || overflow === 'auto' || overflow === 'scroll';
      if (canScroll(overflowY) && element.scrollHeight > element.clientHeight) problems.push(`${element.className} scrolls down`);
      if (canScroll(overflowX) && element.scrollWidth > element.clientWidth) problems.push(`${element.className} scrolls across`);
    }
    for (const button of document.querySelectorAll('button')) {
      const box = button.getBoundingClientRect();
      const name = button.getAttribute('aria-label') ?? button.textContent;
      if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) problems.push(`${name} is cut off`);
      // The middle of each edge, because the corners are round.
      const middle = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const inset = 8;
      const edges = [
        [middle.x, box.top + inset], [middle.x, box.bottom - inset],
        [box.left + inset, middle.y], [box.right - inset, middle.y],
      ] as const;
      for (const [x, y] of edges) {
        if (!button.contains(document.elementFromPoint(x, y))) problems.push(`${name} is covered`);
      }
    }
    return problems;
  });
}

/** A state of a running session. Nothing may scroll, at any supported size. */
async function checkSession(page: Page, name: string): Promise<void> {
  await expectAccessible(page);
  for (const size of [LANDSCAPE, SMALL, PORTRAIT]) {
    await page.setViewportSize(size);
    expect(await layoutProblems(page), `${name} at ${size.width} x ${size.height}`).toEqual([]);
    await savePicture(page, name, size, false);
  }
  await page.setViewportSize(LANDSCAPE);
}

const PAST_PROBES = [
  { type: 'baseline', at: '2026-12-01T16:00:00.000Z', answers: Array.from({ length: 40 }, (_, index) => index % 3 === 0) },
  { type: 'probe', at: '2026-12-08T16:00:00.000Z', answers: [true, true, true, true, false, true, true, true] },
  { type: 'probe', at: '2026-12-09T16:00:00.000Z', answers: [true, true, true, true, true, true, true, true] },
  { type: 'probe', at: '2026-12-10T16:00:00.000Z', answers: [true, true, true, true, true, true, false, true] },
] as const;

test('start, settings and sessions, with nothing recorded yet', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Start a session' })).toBeVisible();
  await checkScreen(page, 'start');
  await page.setViewportSize(LANDSCAPE);
  // There is no room for a second row of students.
  if (content.profiles.length <= 3) {
    await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeInViewport({ ratio: 1 });
  }

  await page.getByRole('link', { name: 'Settings' }).click();
  await checkScreen(page, 'settings');
  await checkScreen(page, 'settings-window', { fullPage: false });
  await page.getByLabel('Questions in a play session').fill('99');
  for (const letter of ['A', 'B']) {
    await page.getByRole('group', { name: 'Letters' }).getByRole('checkbox', { name: letter }).click();
  }
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Not saved. Check the marked settings.')).toBeVisible();
  await checkScreen(page, 'settings-errors');

  await page.getByRole('link', { name: 'Sessions' }).click();
  await checkScreen(page, 'sessions-empty');
});

test('start, settings and sessions, with a history', async ({ page }) => {
  await page.goto('/');
  await addPastSessions(page, [
    ...PAST_PROBES.map((probe) => ({ ...probe, end: true })),
    { type: 'play', at: '2026-12-11T16:00:00.000Z', answers: [true, false, true], end: true },
    { student: 'S-003', type: 'play', at: '2026-12-12T16:00:00.000Z', answers: [true, true] },
  ]);
  await expect(page.getByRole('heading', { name: 'A session was not finished' })).toBeVisible();
  await checkScreen(page, 'start-interrupted');
  await page.getByRole('button', { name: 'Stop this session' }).click();
  await checkScreen(page, 'dialog-stop', { fullPage: false });
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('link', { name: 'Sessions' }).click();
  await expect(page.getByText('Goal met')).toBeVisible();
  await checkScreen(page, 'sessions');
  await page.getByText('Show as a table').click();
  await checkScreen(page, 'sessions-graph-table');

  await page.getByRole('button', { name: /^Void S-001, Probe/ }).first().click();
  await checkScreen(page, 'dialog-void', { fullPage: false });
  await page.getByRole('radio', { name: 'Another reason' }).check();
  await page.getByRole('button', { name: 'Void the session' }).click();
  await expect(page.getByText(/It no longer counts\.$/)).toBeFocused();
  await checkScreen(page, 'sessions-voided');
  await page.getByRole('button', { name: 'Delete all data' }).click();
  await checkScreen(page, 'dialog-delete', { fullPage: false });
});

test('the graph of a baseline alone, and of many probes', async ({ page }) => {
  await page.goto('/');
  const [baseline] = PAST_PROBES;
  await addPastSessions(page, [{ ...baseline, end: true }]);
  await page.getByRole('link', { name: 'Sessions' }).click();
  await expect(page.getByRole('img', { name: /Probes: none yet/ })).toBeVisible();
  await checkScreen(page, 'sessions-baseline-only');

  await page.getByRole('link', { name: 'Start' }).click();
  await addPastSessions(page, Array.from({ length: 20 }, (_, week) => ({
    type: 'probe' as const,
    at: new Date(Date.UTC(2026, 11, 8 + 7 * week, 16)).toISOString(),
    answers: Array.from({ length: 8 }, (_unused, index) => index < 3 + (week * 5) / 19),
    end: true,
  })));
  await page.getByRole('link', { name: 'Sessions' }).click();
  await checkScreen(page, 'sessions-20-probes');
});

test('the start screen with changed settings', async ({ page }) => {
  await saveSettings(page, { items: ['A', 'E', 'M'], game: 'plain' });
  await page.goto('/');
  await expect(page.getByText(/Some settings have been changed/)).toBeVisible();
  await checkScreen(page, 'start-changed');
  await page.getByRole('link', { name: 'See the settings' }).click();
  await checkScreen(page, 'settings-changed');
});

test.describe('without a voice', () => {
  test.use({ voices: 'no voices' });

  test('start, settings and a session', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/This device has no voice of its own/)).toBeVisible();
    await checkScreen(page, 'start-no-voice');
    await page.getByRole('link', { name: 'Settings' }).click();
    await checkScreen(page, 'settings-no-voice');
    await page.getByRole('link', { name: 'Start' }).click();
    await startSession(page);
    await new SessionView(page).question();
    await checkSession(page, 'play-written-prompt');
  });
});

test('play in the gnome village, from the first prompt to the end', async ({ page }) => {
  test.setTimeout(180_000);
  await saveSettings(page, { pause_ms: 5000, light_after: 1, questions_per_session: 4 });
  await page.goto('/');
  await page.evaluate(() => {
    window.fakeSpeech.mode = 'never ends';
  });
  await startSession(page);
  const session = new SessionView(page);
  await expect(session.choices.first()).toHaveAttribute('aria-disabled', 'true');
  await checkSession(page, 'play-1-prompting');
  await page.evaluate(() => {
    window.fakeSpeech.mode = 'works';
  });

  const { right, wrong } = await session.question();
  await expect(page.getByText(/The prompt could not be played/)).toBeVisible();
  await checkSession(page, 'play-2-ready-prompt-failed');
  await session.choices.nth(wrong).click();
  await expect(page.getByText(phrases.try_again)).toBeVisible();
  await checkSession(page, 'play-3-try-again');
  await expect(page.getByText(phrases.try_again)).toBeVisible();
  await session.question();
  await checkSession(page, 'play-4-hint-1');
  await session.choices.nth(wrong).click();
  await session.question();
  await checkSession(page, 'play-5-hint-2');
  await session.choices.nth(right).click();
  await expect(page.getByText(phrases.correct)).toBeVisible();
  await checkSession(page, 'play-6-correct');
  await expect(page.getByText(phrases.correct)).toBeVisible();

  for (let index = 1; index < 4; index += 1) {
    const question = await session.question();
    if (index === 3) await checkSession(page, 'play-7-lanterns-lit');
    await session.choices.nth(question.right).click();
    if (index === 1) {
      await expect(session.moves).toHaveCount(3, { timeout: 10_000 });
      await checkSession(page, 'play-choose-move');
      await page.waitForTimeout(AFTER_REPEAT_GUARD_MS);
      await session.moves.nth(1).click();
      await page.waitForTimeout(450);
      await savePicture(page, 'play-move', LANDSCAPE, false);
      await page.setViewportSize(SMALL);
      await savePicture(page, 'play-move', SMALL, false);
      await page.setViewportSize(PORTRAIT);
      await savePicture(page, 'play-move', PORTRAIT, false);
      await page.setViewportSize(LANDSCAPE);
    }
  }
  await expect(page.getByText(/3 of 4 lanterns lit/)).toBeAttached();
  await checkSession(page, 'play-8-last-answer');
  await expect(page.getByText(phrases.correct)).toBeVisible();
  await session.end();
  await checkSession(page, 'finished');
});

test('a probe, pausing and ending it', async ({ page }) => {
  await saveSettings(page, { pause_ms: 5000 });
  await page.goto('/');
  await startSession(page, { type: 'probe' });
  const session = new SessionView(page);
  const { right } = await session.question();
  await checkSession(page, 'probe-ready');
  await session.choices.nth(right).click();
  await expect(page.getByText(phrases.neutral)).toBeVisible();
  await checkSession(page, 'probe-answered');
  await expect(page.getByText(phrases.neutral)).toBeVisible();
  await session.question();
  await session.pause.click();
  await checkSession(page, 'paused');
  await page.getByRole('button', { name: 'End session' }).click();
  await checkSession(page, 'paused-confirm');
  await page.getByRole('button', { name: 'End session' }).click();
  await checkSession(page, 'finished-early');
});

test('play in the plain game, with standard buttons and written prompts', async ({ page }) => {
  await saveSettings(page, { game: 'plain', pause_ms: 5000 });
  await page.goto('/');
  await startSession(page, { student: 'S-003' });
  const session = new SessionView(page);
  const { wrong } = await session.question();
  await checkSession(page, 'plain-standard');
  await session.choices.nth(wrong).click();
  await expect(page.getByText(phrases.try_again)).toBeVisible();
  await checkSession(page, 'plain-try-again');
  await expect(page.getByText(phrases.try_again)).toBeVisible();
});

test('play with two choices and a Next button', async ({ page }) => {
  await page.goto('/');
  await startSession(page, { student: 'S-002' });
  const session = new SessionView(page);
  await session.choices.nth((await session.question()).right).click();
  await expect(session.next).toBeVisible();
  await checkSession(page, 'play-next');
});

test('play with every letter', async ({ page }) => {
  await saveSettings(page, { items: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] });
  await page.goto('/');
  await startSession(page);
  await new SessionView(page).question();
  await checkSession(page, 'play-26-lanterns');
});

test('answers that cannot be saved', async ({ page }) => {
  await page.goto('/');
  await startSession(page);
  const session = new SessionView(page);
  const { right } = await session.question();
  await page.evaluate(() => {
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('The disk is full.', 'QuotaExceededError');
    };
  });
  await session.choices.nth(right).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await checkSession(page, 'paused-not-saved');
  await page.getByRole('button', { name: 'End session' }).click();
  await page.getByRole('button', { name: 'End session' }).click();
  await checkSession(page, 'finished-not-saved');
  await page.getByRole('button', { name: 'Back to start' }).click();
  await expect(page.getByRole('heading', { name: 'Some records are not saved yet' })).toBeVisible();
  await checkScreen(page, 'start-not-saved');
});

test('an answer that took a second try to save', async ({ page }) => {
  await page.goto('/');
  await startSession(page);
  const session = new SessionView(page);
  const { right } = await session.question();
  await page.evaluate(() => {
    const { add } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.add = () => {
      IDBObjectStore.prototype.add = add;
      throw new DOMException('The disk is full.', 'QuotaExceededError');
    };
  });
  await session.choices.nth(right).click();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await expect(page.getByText(/Everything is saved now/)).toBeVisible();
  await checkSession(page, 'paused-saved-late');
});

test('a second tab says that the app is already open, until the first one closes', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Start a session' })).toBeVisible();
  // A reload is not a second tab.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Start a session' })).toBeVisible();

  const second = await context.newPage();
  await second.goto('/');
  await expect(second.getByRole('heading', { name: 'Gnome Village is already open' })).toBeVisible();
  await checkScreen(second, 'already-open');
  await page.close();
  await second.getByRole('button', { name: 'Reload the page' }).click();
  await expect(second.getByRole('heading', { name: 'Start a session' })).toBeVisible();
});

test.describe('zoomed in', () => {
  /** A 1366 x 768 screen at 200%. */
  const ZOOM_200 = { width: 683, height: 384 };
  /** A 1280 x 1024 screen at 400%. */
  const ZOOM_400 = { width: 320, height: 256 };

  for (const type of ['probe', 'play'] as const) {
    test(`every choice in a ${type} stays in sight at 200%`, async ({ page }) => {
      await page.setViewportSize(ZOOM_200);
      await page.goto('/');
      await startSession(page, { type });
      await new SessionView(page).question();
      await savePicture(page, `zoom-${type}`, ZOOM_200, false);
      expect(await layoutProblems(page)).toEqual([]);
    });
  }

  test('the teacher screens fit across at 400%, and nothing covers the settings', async ({ page }) => {
    await page.setViewportSize(ZOOM_400);
    await page.goto('/');
    for (const name of ['Start', 'Settings', 'Sessions']) {
      await page.getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
      const tooWide = await page.evaluate(() => [
        ...[document.documentElement].filter((root) => root.scrollWidth > root.clientWidth),
        ...[...document.querySelectorAll('nav a')].filter((link) => link.getBoundingClientRect().right > innerWidth),
      ].map((element) => element.outerHTML.slice(0, 80)));
      expect(tooWide, name).toEqual([]);
      await savePicture(page, `zoom-${name.toLowerCase()}`, ZOOM_400, false);
    }

    await page.getByRole('link', { name: 'Settings' }).click();
    const controls = page.locator('form').locator('input, select');
    await expect(controls.first()).toBeVisible();
    for (const control of await controls.all()) {
      await control.focus();
      const isInSight = await control.evaluate((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return document.elementFromPoint(left + width / 2, top + height / 2) === element;
      });
      expect(isInSight, await control.evaluate((element) => element.outerHTML)).toBe(true);
    }
  });
});

test('the progress bar still fills up with a contrast theme', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  await startSession(page, { type: 'probe' });
  const session = new SessionView(page);
  await session.choices.nth((await session.question()).right).click();
  await session.question();
  await savePicture(page, 'probe-contrast-theme', LANDSCAPE, false);
  const [track, fill] = await page.getByRole('progressbar').evaluate((bar) =>
    [bar, bar.firstElementChild!].map((element) => getComputedStyle(element).backgroundColor));
  expect(fill).not.toBe(track);
});

test('every word on the graph can be read with a contrast theme', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await page.goto('/');
  await addPastSessions(page, PAST_PROBES.map((probe) => ({ ...probe, end: true })));
  await page.getByRole('link', { name: 'Sessions' }).click();
  const graph = page.getByRole('img', { name: /^Graph/ });
  await expect(graph).toBeVisible();
  await graph.screenshot({ path: 'test-results/screens/graph-contrast-theme.png' });
  const fills = await graph.locator('text').evaluateAll((texts) => texts.map((text) => getComputedStyle(text).fill));
  const textColor = await page.locator('body').evaluate((body) => getComputedStyle(body).color);
  expect(new Set(fills)).toEqual(new Set([textColor]));
});

test('a mistake in a content file names the file and the field', async ({ page }) => {
  // The content is part of the script, so the mistake is made there on its way to the browser.
  await page.route(/\.js(on)?(\?|$)/, async (route) => {
    const response = await route.fetch();
    const text = await response.text();
    await route.fulfill({ response, body: text.replace(/(choices_shown\\?": )3/, '$17') });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Some content files need fixing' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'content/defaults.json' }))
    .toContainText('field choices_shown: must be 2 or 3');
  await checkScreen(page, 'content-error');
});

test.describe('when the browser blocks storage', () => {
  test.use({ expectedErrors: /The event log could not be opened/ });

  test('the app says why it cannot start', async ({ page }) => {
    await page.addInitScript(() => {
      IDBFactory.prototype.open = () => {
        throw new DOMException('Blocked.', 'SecurityError');
      };
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'This browser cannot save sessions' })).toBeVisible();
    await checkScreen(page, 'no-storage');
  });
});
