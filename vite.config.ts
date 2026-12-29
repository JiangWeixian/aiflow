import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { isDev, r } from './scripts/utils.ts'

export const sharedConfig = {
  resolve: {
    alias: {
      '~/': `${r('src')}/`,
    },
  },
  define: {
    '__DEV__': JSON.stringify(isDev),
    'process.env.NODE_ENV': JSON.stringify(isDev ? 'development' : 'production'),
  },
}

export default defineConfig({
  ...sharedConfig,
  root: r('src'),
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    outDir: r('extension/dist/contentScripts'),
    minify: !isDev,
    cssCodeSplit: false,
    emptyOutDir: false,
    sourcemap: false,
    lib: {
      entry: r('src/contentScripts/index.tsx'),
      formats: ['iife'],
      name: 'aiflow',
      cssFileName: 'style',
    },
    rollupOptions: {
      output: {
        entryFileNames: 'index.global.js',
        format: 'iife',
      },
    },
  },
})
