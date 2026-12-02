/**
 * A8: a request body over the limit gets a JSON 413 (not HTML) with the
 * limit and how to fix it.
 */
import { describe, expect, test } from 'vitest'

import { baseUrl } from './helpers.js'

describe('A8 payload too large as JSON', () => {
  test('413 JSON with payload_too_large, the byte limit and a hint', async () => {
    const capabilities = (await (await fetch(`${baseUrl()}/capabilities`)).json()) as {
      limits: { max_body_bytes: number }
    }
    const limit = capabilities.limits.max_body_bytes
    const code = `flowchart LR\n  A["${'x'.repeat(limit + 1024)}"]`
    const res = await fetch(`${baseUrl()}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, format: 'png' })
    })
    expect(res.status).toBe(413)
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = (await res.json()) as Record<string, unknown>
    expect(body.error_type).toBe('payload_too_large')
    expect(body.error_constraint).toBe('max_body_bytes')
    expect(body.status_code).toBe(413)
    const message = String(body.error_message)
    expect(message).toContain(String(limit))
    expect(message).toMatch(/icon/i)
    expect(message).toMatch(/split/i)
  })

  test('other body errors keep their current behavior (malformed JSON stays 400)', async () => {
    const res = await fetch(`${baseUrl()}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"code": '
    })
    expect(res.status).toBe(400)
  })
})
