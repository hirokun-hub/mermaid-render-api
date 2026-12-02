/**
 * CLI mode PNG renders twice (PNG + SVG for the size). Both share one
 * deadline = start + timeout_ms; the second render only gets what is left.
 */
import { describe, expect, test } from 'vitest'

import { CliFallbackAdapter } from '../../src/renderer/cliFallbackAdapter.js'

interface FakeCall {
  format: string
  timeoutMs: number
}

function adapterWithFakeRenderer(durations: Record<string, number>) {
  const adapter = new CliFallbackAdapter()
  const calls: FakeCall[] = []
  const fake = {
    async render(_id: string, _code: string, format: 'svg' | 'png', timeoutMs: number) {
      calls.push({ format, timeoutMs })
      const needed = durations[format]
      // Behaves like execFile with a timeout: killed when the budget runs out.
      await new Promise((resolve) => setTimeout(resolve, Math.min(needed, timeoutMs)))
      if (needed > timeoutMs) {
        return { success: false, stderr: '', exitCode: null, errorType: 'timeout' as const }
      }
      const data =
        format === 'svg'
          ? Buffer.from('<svg viewBox="0 0 900 100"></svg>')
          : Buffer.alloc(24)
      return { success: true, data, exitCode: 0 }
    }
  }
  ;(adapter as unknown as { renderer: typeof fake }).renderer = fake
  return { adapter, calls }
}

const input = (timeoutMs: number) => ({
  requestId: 'deadline-test',
  code: 'flowchart LR\n  A --> B',
  format: 'png' as const,
  timeoutMs,
  scale: 3,
  mermaidConfig: {}
})

describe('CLI mode deadline', () => {
  test('first render fits, both do not: 504 (timeout) close to timeout_ms', async () => {
    const { adapter, calls } = adapterWithFakeRenderer({ png: 400, svg: 400 })
    const started = Date.now()
    const result = await adapter.render(input(600))
    const elapsed = Date.now() - started

    expect(result.success).toBe(false)
    expect(result.errorType).toBe('timeout')
    expect(calls.map((c) => c.format)).toEqual(['png', 'svg'])
    expect(calls[1].timeoutMs).toBeLessThanOrEqual(600 - 400 + 20)
    expect(elapsed).toBeLessThan(600 + 150)
  })

  test('both fit: success with the SVG viewBox as the diagram size', async () => {
    const { adapter } = adapterWithFakeRenderer({ png: 50, svg: 50 })
    const result = await adapter.render(input(1000))
    expect(result.success).toBe(true)
    expect(result.diagramWidth).toBe(900)
    expect(result.diagramHeight).toBe(100)
  })

  test('nothing left for the second render: 504 without starting it', async () => {
    const { adapter, calls } = adapterWithFakeRenderer({ png: 300, svg: 10 })
    // The PNG render uses up the whole budget (it succeeds exactly at the limit).
    const result = await adapter.render(input(300))
    expect(result.success).toBe(false)
    expect(result.errorType).toBe('timeout')
    expect(calls.map((c) => c.format)).toEqual(['png'])
  })
})
