import { test as base, expect } from '@playwright/test';
import { installFakeSpeech, type VoiceMode } from './fake-speech';

export { expect };

interface Options {
  /** `real` leaves the browser's own speech alone. */
  voices: VoiceMode | 'real';
  /** Console errors that the test causes on purpose. */
  expectedErrors: RegExp | null;
}

/** Every test also checks that the console stays clean and that nothing leaves the app's own origin. */
export const test = base.extend<Options & { cleanRun: void }>({
  voices: ['works', { option: true }],
  expectedErrors: [null, { option: true }],

  context: async ({ context, voices }, use) => {
    if (voices !== 'real') await context.addInitScript(installFakeSpeech, voices);
    await use(context);
  },

  cleanRun: [
    async ({ context, baseURL, expectedErrors }, use) => {
      const complaints: string[] = [];
      const elsewhere: string[] = [];
      context.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') complaints.push(message.text());
      });
      context.on('weberror', (error) => complaints.push(String(error.error())));
      context.on('request', (request) => {
        const { protocol, origin } = new URL(request.url());
        if (protocol.startsWith('http') && origin !== baseURL) elsewhere.push(request.url());
      });

      await use();

      expect(complaints.filter((text) => !expectedErrors?.test(text)), 'console errors and warnings').toEqual([]);
      expect(elsewhere, 'requests to other origins').toEqual([]);
    },
    { auto: true },
  ],
});
