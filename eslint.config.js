import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
export default [
  { ignores: ['vendor/engine2/data.gen.js'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
    },
  },
]
