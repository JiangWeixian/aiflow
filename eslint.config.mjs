import antfu from '@antfu/eslint-config'
import chromeExtensions from 'eslint-plugin-chrome-extensions'

export default antfu(
  {
    react: true,
    typescript: true,
    ignores: [
      'dist',
      'public',
      'extension',
      'release',
      '.superpowers',
    ],
  },
  {
    files: ['src/**/*.{cjs,cts,js,jsx,mjs,mts,ts,tsx}'],
    ...chromeExtensions.configs.recommended,
  },
  {
    files: ['src/features/extensions/group-tabs/language-model.ts'],
    rules: {
      'vars-on-top': 'off',
    },
  },
  {
    files: ['pnpm-workspace.yaml'],
    rules: {
      'pnpm/yaml-enforce-settings': 'off',
    },
  },
)
