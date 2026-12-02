import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // e2e needs a running server / Docker: run with npm run test:e2e
    exclude: ['test/e2e/**', 'node_modules/**'],
    testTimeout: 30000
  }
})
