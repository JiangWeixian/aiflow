import { defineConfig } from 'vite'

import { isDev, r } from './scripts/utils.ts'
import { sharedConfig } from './vite.config.ts'

export default defineConfig({
  ...sharedConfig,
  root: r('src'),
  build: {
    outDir: r('extension/dist/background'),
    minify: !isDev,
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: r('src/background/main.ts'),
      formats: ['iife'],
      name: 'aiflowBackground',
    },
    rollupOptions: {
      output: {
        entryFileNames: 'index.js',
        format: 'iife',
      },
    },
  },
})
