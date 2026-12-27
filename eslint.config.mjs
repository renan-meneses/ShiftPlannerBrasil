import angular from 'angular-eslint';
import tseslint from 'typescript-eslint';

const withFiles = (configs, files) => configs.map((c) => ({ ...c, files }));

export default tseslint.config(
  { ignores: ['dist/**', '.angular/**', 'node_modules/**', 'coverage/**', 'playwright-report/**', 'test-results/**'] },
  ...tseslint.configs.recommended.map((c) => ({ ...c, files: ['**/*.ts', '**/*.mjs'] })),
  ...withFiles(angular.configs.tsRecommended, ['**/*.ts']),
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['**/*.component.ts'],
    processor: angular.processInlineTemplates,
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@angular-eslint/directive-selector': 'off',
      '@angular-eslint/component-selector': 'off',
    },
  },
  ...withFiles(angular.configs.templateRecommended, ['**/*.html']),
  ...withFiles(angular.configs.templateAccessibility, ['**/*.html']),
  {
    files: ['**/*.html'],
    rules: {
      '@angular-eslint/template/alt-text': 'off',
      '@angular-eslint/template/label-has-associated-control': 'off',
    },
  },
);
