import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/**
 * The layer rule from technical-spec.md, "Code structure". Each layer may import
 * only what is listed there. `types` means `import type` only.
 */
const LAYERS = ['core', 'templates', 'games', 'input', 'platform', 'settings', 'app'];
const MAY_IMPORT = {
  core: {},
  templates: { core: 'all' },
  games: { templates: 'all', core: 'types' },
  input: { core: 'types' },
  platform: { core: 'types' },
};

/** Matches '@/layer/...' and '../layer/...' for another layer. A './layer' is a file of its own. */
const layerRegex = (names) => `^(@/|(\\./)?(\\.\\./)+(src/)?)(${names.join('|')})(/|$)`;

/** no-restricted-imports does not look at import(), so the same patterns are checked here. */
const dynamicImportRule = (patterns) => [
  'error',
  ...patterns.map(({ regex, message }) => ({
    // A selector's regex may not contain a slash.
    selector: `ImportExpression[source.value=/${regex.replaceAll('/', '\\u002F')}/]`,
    message,
  })),
  {
    selector: "ImportExpression:not([source.type='Literal'])",
    message: 'Write the path as a plain string, so that the layer rule can check it.',
  },
];

function layerRule(layer, extraPatterns = []) {
  const allowed = MAY_IMPORT[layer];
  const banned = LAYERS.filter((l) => l !== layer && !allowed[l]);
  const typeOnly = LAYERS.filter((l) => allowed[l] === 'types');
  const patterns = [
    { regex: layerRegex(banned), message: `src/${layer} may not import this layer.` },
    ...extraPatterns,
  ];
  if (typeOnly.length) {
    patterns.push({
      regex: layerRegex(typeOnly),
      allowTypeImports: true,
      message: `src/${layer} may only use "import type" here.`,
    });
  }
  return {
    files: [`src/${layer}/**/*.{ts,tsx}`],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns }],
      'no-restricted-syntax': dynamicImportRule(patterns),
    },
  };
}

const IMPURE_GLOBALS = [
  'window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'indexedDB',
  'performance', 'crypto', 'fetch', 'setTimeout', 'setInterval', 'requestAnimationFrame',
  'queueMicrotask', 'speechSynthesis', 'process', 'Date', 'globalThis', 'self',
];

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'node_modules', 'test-results', 'playwright-report', 'public'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  layerRule('core', [
    { regex: '^(react|react-dom|idb)(/|$)', message: 'The learning core has no UI or storage.' },
    { regex: '^node:', message: 'The learning core runs anywhere.' },
  ]),
  layerRule('templates'),
  layerRule('games'),
  layerRule('input'),
  layerRule('platform'),
  {
    files: ['src/core/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...IMPURE_GLOBALS.map((name) => ({ name, message: 'The learning core is pure. Pass this in through Ctx.' })),
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded generator in core/random.ts.' },
      ],
    },
  },
);
