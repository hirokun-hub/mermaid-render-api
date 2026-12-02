/**
 * Step 5 (real browser): when a PNG request times out, its browser context is
 * collected, readiness stays OK, and the next request succeeds.
 */
import { describe, expect, test } from 'vitest'

import { httpRequest } from '../helpers/http.js'
import { startTestServer } from '../helpers/server.js'

process.env.RENDERER_MODE = 'programmatic'

function bigGrid(): string {
  const lines = ['flowchart LR']
  for (let r = 0; r < 24; r += 1) {
    const chain: string[] = []
    for (let c = 0; c < 18; c += 1) chain.push(`n${r}_${c}["box ${r}-${c} with a long label"]`)
    lines.push(`  ${chain.join(' --> ')}`)
  }
  return lines.join('\n')
}

describe('PNG timeout recovery (programmatic)', () => {
  test('504 on timeout, then the next PNG request succeeds', async () => {
    const server = await startTestServer()
    try {
      const timedOut = await httpRequest(`${server.baseUrl}/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: bigGrid(), format: 'png', timeout_ms: 1000 })
      })
      expect(timedOut.status).toBe(504)
      expect(JSON.parse(timedOut.body.toString('utf8')).error_type).toBe('timeout')

      const ready = await httpRequest(`${server.baseUrl}/readyz`)
      expect(ready.status).toBe(200)

      const next = await httpRequest(`${server.baseUrl}/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'flowchart LR\n  A --> B', format: 'png' })
      })
      expect(next.status).toBe(200)
      expect(next.headers['x-image-scale']).toBe('3')
    } finally {
      await server.close()
    }
  }, 120000)
})
