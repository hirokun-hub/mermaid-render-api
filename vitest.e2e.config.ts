import { defineConfig } from 'vitest/config'

// e2e: talks to a running server (E2E_BASE_URL) and, for some checks, to
// Docker (E2E_IMAGE). Not part of `npm test`.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['test/e2e/**/*.e2e.test.ts'],
    testTimeout: 180000,
    hookTimeout: 300000,
    fileParallelism: false
  }
})
