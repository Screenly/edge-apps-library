import path from 'node:path'
import { fileURLToPath } from 'node:url'
import eslint from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// Apps lint with this file too (edge-apps-scripts lint), from their own root.
const LIBRARY_ROOT = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig(
  eslint.configs.recommended,
  tseslint.configs.recommended,
  globalIgnores([
    'dist/',
    'node_modules/',
    'static/js/',
    'build/',
    'tailwind.config.js',
  ]),
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'complexity': ['error', { max: 20 }],
      'max-lines-per-function': ['error', {
        max: 70,
        skipBlankLines: true,
        skipComments: true,
      }],
      'max-lines': ['error', {
        max: 300,
        skipBlankLines: true,
        skipComments: true,
      }],
    },
  },
  {
    files: ['scripts/**/*.js', 'bin/**/*.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // The dev server panel must stay out of production bundles: library code
    // may only take types from it. The dev server loads it separately.
    // basePath keeps this to the library's own src/, not an app's.
    basePath: LIBRARY_ROOT,
    files: ['src/**/*.ts'],
    ignores: [
      'src/components/dev-tools/dev-server-*.ts',
      'src/components/dev-tools/settings-form.ts',
      '**/*.test.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', {
        patterns: [{
          group: [
            '**/dev-server-panel*',
            '**/settings-form*',
            '**/dev-server-entry*',
          ],
          allowTypeImports: true,
          message: 'Load dev server panel code through dev-server-entry.ts.',
        }],
      }],
    },
  },
  {
    files: ['**/*.test.ts', '**/*.spec.ts'],
    rules: {
      'max-lines': 'off',
      'max-lines-per-function': 'off',
    },
  },
)
