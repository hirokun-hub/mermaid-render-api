/**
 * Step 5: PNG = measure the SVG, decide the scale within MAX_PNG_PIXELS,
 * take the PNG; redo once with a smaller scale if the real PNG is over the
 * limit; one timeout covers both renders.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { BrowserContext } from 'puppeteer'

import type { BrowserPool } from '../../src/renderer/browserPool.js'
import { ProgrammaticAdapter } from '../../src/renderer/programmaticAdapter.js'

const renderMermaidMock = vi.hoisted(() => vi.fn())

vi.mock('@mermaid-js/mermaid-cli', () => ({
  renderMermaid: renderMermaidMock
}))

const svgOf = (width: number, height: number) => ({
  data: new Uint8Array(Buffer.from(`<svg id="x" viewBox="0 0 ${width} ${height}"></svg>`))
})

function pngOf(width: number, height: number) {
  const buf = Buffer.alloc(24)
  buf.writeUInt32BE(0x89504e47, 0)
  buf.writeUInt32BE(0x0d0a1a0a, 4)
  buf.writeUInt32BE(13, 8)
  buf.write('IHDR', 12, 'ascii')
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  return { data: new Uint8Array(buf) }
}

const delayed = <T>(value: T, ms: number) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

describe('ProgrammaticAdapter PNG plan', () => {
  beforeEach(() => {
    renderMermaidMock.mockReset()
  })

  test('measures with SVG, then draws the PNG at full size (viewport = width + body margins)', async () => {
    renderMermaidMock
      .mockResolvedValueOnce(svgOf(1000.4, 500))
      .mockResolvedValueOnce(pngOf(3003, 1500))
    const { adapter } = await readyAdapter()

    const result = await adapter.render(input({ format: 'png' }))

    expect(result.success).toBe(true)
    expect(renderMermaidMock.mock.calls[0][2]).toBe('svg')
    expect(renderMermaidMock.mock.calls[0][3]).not.toHaveProperty('viewport')
    expect(renderMermaidMock.mock.calls[1][2]).toBe('png')
    expect(renderMermaidMock.mock.calls[1][3].viewport).toMatchObject({
      width: 1001 + 16,
      deviceScaleFactor: 3
    })
    expect(result).toMatchObject({
      diagramWidth: 1000.4,
      diagramHeight: 500,
      imageWidth: 3003,
      imageHeight: 1500,
      imageScale: 3,
      warnings: []
    })
  })

  test('over the limit by estimate: a smaller scale is used and reported', async () => {
    renderMermaidMock
      .mockResolvedValueOnce(svgOf(3000, 2000))
      .mockResolvedValueOnce(pngOf(3001, 2001))
    const { adapter } = await readyAdapter()

    const result = await adapter.render(input({ format: 'png', scale: 3 }))

    expect(renderMermaidMock.mock.calls[1][3].viewport.deviceScaleFactor).toBe(1)
    expect(result.imageScale).toBe(1)
    expect(result.warnings).toEqual([
      { code: 'png_scale_reduced', detail: { requested: 3, applied: 1 } }
    ])
  })

  test('real PNG over the limit: drawn once more with a smaller scale; header and warning follow the final PNG', async () => {
    renderMermaidMock
      .mockResolvedValueOnce(svgOf(1000, 500))
      .mockResolvedValueOnce(pngOf(5000, 3000)) // 15M: more than estimated
      .mockResolvedValueOnce(pngOf(2600, 1300))
    const { adapter } = await readyAdapter()

    const result = await adapter.render(input({ format: 'png', scale: 3 }))

    expect(renderMermaidMock).toHaveBeenCalledTimes(3)
    const secondScale = renderMermaidMock.mock.calls[2][3].viewport.deviceScaleFactor as number
    expect(secondScale).toBeLessThan(3)
    expect(result.success).toBe(true)
    expect(result.imageWidth).toBe(2600)
    expect(result.imageScale).toBe(secondScale)
    expect(result.warnings).toEqual([
      { code: 'png_scale_reduced', detail: { requested: 3, applied: secondScale } }
    ])
  })

  test('still over the limit after the redo: fails instead of returning a too-large PNG', async () => {
    renderMermaidMock
      .mockResolvedValueOnce(svgOf(1000, 500))
      .mockResolvedValueOnce(pngOf(5000, 3000))
      .mockResolvedValueOnce(pngOf(5000, 3000))
    const { adapter, pool } = await readyAdapter()

    const result = await adapter.render(input({ format: 'png' }))

    expect(result.success).toBe(false)
    expect(result.errorType).toBe('render_error')
    expect(pool.discard).toHaveBeenCalledWith(pool.context)
  })

  test('one timeout covers both the measuring render and the PNG render', async () => {
    renderMermaidMock
      .mockImplementationOnce(() => delayed(svgOf(100, 100), 150))
      .mockImplementationOnce(() => delayed(pngOf(300, 300), 150))
    const { adapter, pool } = await readyAdapter()

    const started = Date.now()
    const result = await adapter.render(input({ format: 'png', timeoutMs: 200 }))

    expect(result.success).toBe(false)
    expect(result.errorType).toBe('timeout')
    expect(Date.now() - started).toBeLessThan(290)
    // The context is handed back to the pool (closed and replaced), not leaked.
    expect(pool.recordTimeout).toHaveBeenCalledWith(pool.context)
  })
})

function input(overrides: Partial<Parameters<ProgrammaticAdapter['render']>[0]> = {}) {
  return {
    requestId: 'req-1',
    code: 'graph TD\nA-->B',
    format: 'svg' as const,
    timeoutMs: 5000,
    mermaidConfig: {},
    ...overrides
  }
}

async function readyAdapter() {
  const context = {} as BrowserContext
  const pool = {
    context,
    start: vi.fn(async () => undefined),
    acquire: vi.fn(async () => context),
    release: vi.fn(),
    discard: vi.fn(),
    recordTimeout: vi.fn(),
    close: vi.fn(async () => undefined)
  }
  const adapter = new ProgrammaticAdapter(pool as unknown as BrowserPool)
  await adapter.ready()
  return { adapter, pool }
}
