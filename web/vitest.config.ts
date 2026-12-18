import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    env: { VITE_USE_MOCK: 'false' },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
    css: false,
  },
})
