import ts from 'typescript-eslint'

export default [
  {ignores: ['dist/**', 'node_modules/**', 'scaffold/**', 'test-results/**', 'playwright-report/**', '.data/**']},
  {files: ['**/*.mjs'], rules: {'no-undef': 'off', 'no-unreachable': 'error', 'no-debugger': 'error'}},
  ...ts.configs.recommended.map(config => ({...config, files: ['web/**/*.ts', 'web/**/*.tsx']}))
]
