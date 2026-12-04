import { defineConfig } from 'vitest/config'

import { PRODUCTION_ONLY_E2E } from './vitest.e2e.config.js'

// After a production deployment only (B3). Needs E2E_BASE_URL (production)
// and E2E_EXPECTED_IMAGE_ID (the image id that passed the 3101 trial).
// Written out in full: mergeConfig would join the include/exclude lists.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: PRODUCTION_ONLY_E2E,
    testTimeout: 180000,
    hookTimeout: 300000,
    fileParallelism: false
  }
})
