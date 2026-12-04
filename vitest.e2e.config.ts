import { defineConfig } from 'vitest/config'

// e2e: talks to a running server (E2E_BASE_URL) and, for some checks, to
// Docker (E2E_IMAGE). Not part of `npm test`.
// Checks that only make sense after a production deployment (B3) are left out
// here and run by `npm run test:e2e:production` (vitest.e2e-production.config.ts).
export const PRODUCTION_ONLY_E2E = ['test/e2e/b3_*.e2e.test.ts']

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['test/e2e/**/*.e2e.test.ts'],
    exclude: PRODUCTION_ONLY_E2E,
    testTimeout: 180000,
    hookTimeout: 300000,
    fileParallelism: false
  }
})
