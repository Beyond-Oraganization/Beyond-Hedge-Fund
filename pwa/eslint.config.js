import js from '@eslint/js'
import globals from 'globals'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['node_modules', 'public', 'coverage', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      // The app runs in the browser: Node's globals have no business here.
      'no-restricted-globals': ['error', 'process', 'require', '__dirname'],
      'jsx-a11y/no-autofocus': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // The one place that rounds, language/numbers.ts, is left out, and so are the tests.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/language/numbers.ts', 'src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          // A chart's path (`x(…)`, `y(…)`) needs a point as its decimal mark, always; what people read goes through the formatter.
          selector: "MemberExpression[property.name='toFixed']:not([object.type='CallExpression'][object.callee.name=/^[xy]$/])",
          message: 'Write figures people see with fmtRatio (language/numbers.ts) or format.ts; toFixed is for a chart’s path: x(…).toFixed(1).',
        },
      ],
    },
  },
  {
    files: ['**/*.mjs', 'build/**', '*.config.{ts,js}', 'e2e/**', 'scripts/**', 'mock-bot/**', 'src/**/*.node.test.ts'],
    languageOptions: { globals: globals.node },
  },
)
