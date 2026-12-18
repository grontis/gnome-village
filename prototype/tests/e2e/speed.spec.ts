import { SessionView, startSession } from './support/app';
import { expect, test } from './support/test';

const LIMIT_MS = 100;

test.use({ hasTouch: true });

for (const type of ['play', 'probe'] as const) {
  test(`a tap in ${type} shows within ${LIMIT_MS} ms on a processor four times slower`, async ({ page, context }) => {
    await page.goto('/');
    await startSession(page, { type });
    const session = new SessionView(page);
    session.pressMove = (move) => move.tap();
    await session.question();

    // From the moment the browser received the tap to the first frame that shows the response.
    await page.evaluate(() => {
      const times: number[] = [];
      Object.assign(window, { reactionTimes: times });
      document.addEventListener('click', (event) => {
        const look = () => requestAnimationFrame(() => {
          const message = document.querySelector('[aria-live="polite"]')?.textContent;
          if (!message) return look();
          // This frame is being drawn now. A task after it runs once it has been.
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => times.push(performance.now() - event.timeStamp);
          port2.postMessage(null);
        });
        look();
      }, { capture: true });
    });
    const devtools = await context.newCDPSession(page);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    await session.answerAll(5, ({ right }) => session.choices.nth(right).tap());
    await session.question();
    const times = await page.evaluate(() => (window as unknown as { reactionTimes: number[] }).reactionTimes);
    console.log(`${type}: ${times.map((time) => time.toFixed(0)).join(', ')} ms`);
    // In play, two of the taps choose a move.
    expect(times).toHaveLength(type === 'play' ? 7 : 5);
    expect(Math.max(...times)).toBeLessThan(LIMIT_MS);
  });
}
