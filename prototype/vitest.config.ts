import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

// Tests run in Node by default. A test that needs a DOM starts with
//   // @vitest-environment jsdom
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      include: ['src/**/*.test.{ts,tsx}', 'tests/unit/**/*.test.{ts,tsx}'],
      environment: 'node',
      restoreMocks: true,
    },
  }),
);
