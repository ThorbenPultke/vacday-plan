import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.cache', 'dist', 'coverage', 'node_modules', 'test-results'] },
  js.configs.recommended,
  tseslint.configs.strict,
  { files: ['src/web/**/*.{ts,tsx}'], ...reactHooks.configs.flat.recommended },
  {
    files: ['public/sw.js'],
    languageOptions: {
      globals: { self: false, caches: false, fetch: false, URL: false, setTimeout: false },
    },
  },
  {
    // Runs in the browser and in Node.js, so it stays free of both.
    files: ['src/shared/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': ['error', 'window', 'document', 'navigator', 'process', 'Buffer'],
      'no-restricted-imports': ['error', { patterns: ['node:*', 'preact*', '../web/*'] }],
    },
  },
);
