import js from '@eslint/js'
import globals from 'globals'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'
import language from './src/language/finished.json' with { type: 'json' }

// The rules of `no-restricted-syntax`: a later block replaces the whole rule, so each block names all that hold for its files.
/** The one place that rounds is language/numbers.ts. */
const toFixed = {
  // A chart's path (`x(…)`, `y(…)`) needs a point as its decimal mark, always; what people read goes through the formatter.
  selector: "MemberExpression[property.name='toFixed']:not([object.type='CallExpression'][object.callee.name=/^[xy]$/])",
  message: 'Write figures people see with fmtRatio (language/numbers.ts) or format.ts; toFixed is for a chart’s path: x(…).toFixed(1).',
}
const tInside = {
  selector: ':matches(TaggedTemplateExpression[tag.name=/^(t|rich)$/], TaggedTemplateExpression[tag.callee.object.name="t"]):not(:function *)',
  message: 'Say it inside a function: the language can change while the app runs.',
}
/** A text the bot sent, by the names it has in this app. */
// A form's own errors (`errors.name?.message`) are sentences of the app, said where the form makes them.
const SAID = 'MemberExpression[property.name=/^(message|hint|refusal|unchecked|lastError|reason|text)$/]:not([object.object.property.name="errors"]):not([object.object.name="errors"]):not(JSXAttribute[name.name="key"] *)'
const said = {
  selector: [
    `JSXExpressionContainer > ${SAID}`,
    `JSXExpressionContainer > ChainExpression > ${SAID}`,
    `JSXExpressionContainer ConditionalExpression > ${SAID}:not(.test)`,
    `JSXExpressionContainer LogicalExpression > ${SAID}.right`,
    `JSXExpressionContainer LogicalExpression[operator="??"] > ${SAID}.left`,
    `JSXExpressionContainer TemplateLiteral > ${SAID}`,
    `TaggedTemplateExpression > TemplateLiteral > ${SAID}`,
  ].join(', '),
  message: 'What the bot said goes through say() where it is drawn.',
}
const tests = 'src/**/*.test.{ts,tsx}'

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
    files: ['src/**/*.{ts,tsx}'],
    ignores: [tests],
    rules: { 'no-restricted-syntax': ['error', toFixed, tInside] },
  },
  {
    // The files that speak every language (language/finished.json). DesignPage is for developers.
    files: language.finished.map((entry) => (/\.tsx?$/.test(entry) ? `src/${entry}` : `src/${entry}/**/*.{ts,tsx}`)),
    ignores: [tests, ...language.except.map((file) => `src/${file}`)],
    rules: { 'no-restricted-syntax': ['error', toFixed, tInside, said] },
  },
  {
    files: ['src/language/numbers.ts'],
    rules: { 'no-restricted-syntax': ['error', tInside, said] },
  },
  {
    files: ['**/*.mjs', 'build/**', '*.config.{ts,js}', 'e2e/**', 'scripts/**', 'mock-bot/**', 'src/**/*.node.test.ts'],
    languageOptions: { globals: globals.node },
  },
)
