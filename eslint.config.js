// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

// Hiragana/Katakana, CJK ideographs, Hangul and CJK compatibility ideographs. Any of these inside a
// string, template literal or JSX text means a user-visible string bypassed i18n.
const CJK = '/[\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff]/';
const CJK_MESSAGE = 'User-visible strings must go through i18n (t()).';

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.ts', 'src/i18n/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: `Literal[value=${CJK}]`, message: CJK_MESSAGE },
        { selector: `TemplateElement[value.raw=${CJK}]`, message: CJK_MESSAGE },
        { selector: `JSXText[value=${CJK}]`, message: CJK_MESSAGE },
      ],
    },
  },
]);
