/**
 * A4: a PNG over the pixel limit is drawn at a smaller scale (200 + warning),
 * and the limit can be changed with MAX_PNG_PIXELS.
 */
import { afterAll, describe, expect, test } from 'vitest'

import { readPngSize } from '../helpers/imageInspect.js'
import {
  gridDiagram,
  numberHeader,
  postRender,
  removeContainer,
  requireEnv,
  startContainer,
  type RenderResponse
} from './helpers.js'

const DEFAULT_LIMIT = 12_000_000
const SMALL_LIMIT = 1_000_000
const SMALL_CONTAINER = 'mra-e2e-a4-small-limit'
const SMALL_PORT = Number(process.env.E2E_A4_PORT ?? 3104)
const EDGE_CONTAINER = 'mra-e2e-a4-edge-limit'
const EDGE_PORT = Number(process.env.E2E_A4_EDGE_PORT ?? 3106)

function expectReduced(res: RenderResponse, limit: number, requested: number): number {
  expect(res.status).toBe(200)
  const width = numberHeader(res, 'x-image-width')
  const height = numberHeader(res, 'x-image-height')
  const png = readPngSize(res.body)
  expect({ width, height }).toEqual(png)
  expect(width * height).toBeLessThanOrEqual(limit)
  const scale = numberHeader(res, 'x-image-scale')
  expect(scale).toBeLessThan(requested)
  const warning = res.warnings.find((w) => w.code === 'png_scale_reduced')
  expect(warning).toBeDefined()
  expect(warning?.field).toBe('scale')
  // The warning names the scale of the PNG actually returned.
  expect(warning?.value).toBe(`${requested}->${scale}`)
  // The PNG really is drawn at that scale (not shrunk some other way).
  expect(Math.abs(png.width - numberHeader(res, 'x-diagram-width') * scale)).toBeLessThanOrEqual(
    Math.max(4, Math.ceil(scale) + 1)
  )
  return scale
}

describe('A4 PNG pixel limit', () => {
  afterAll(async () => {
    await removeContainer(SMALL_CONTAINER)
    await removeContainer(EDGE_CONTAINER)
  })

  test('over the default limit at scale 3: 200, smaller whole-number scale, warning', async () => {
    const res = await postRender({
      code: gridDiagram(20, 10, 300, 60),
      format: 'png',
      timeout_ms: 30000
    })
    const scale = expectReduced(res, DEFAULT_LIMIT, 3)
    expect(Number.isInteger(scale)).toBe(true)
  })

  test('over the limit even at scale 1: a scale below 1 is used', async () => {
    const res = await postRender({
      code: gridDiagram(22, 14, 400, 80),
      format: 'png',
      timeout_ms: 30000
    })
    const scale = expectReduced(res, DEFAULT_LIMIT, 3)
    expect(scale).toBeLessThan(1)
  })

  test('MAX_PNG_PIXELS set on the container becomes the limit', async () => {
    const url = await startContainer({
      image: requireEnv('E2E_IMAGE'),
      name: SMALL_CONTAINER,
      port: SMALL_PORT,
      env: { MAX_PNG_PIXELS: String(SMALL_LIMIT) }
    })
    // About 800 x 250 CSS px: 1.8M pixels at scale 3, over the 1M limit.
    const res = await postRender({ code: gridDiagram(3, 3, 200, 60), format: 'png' }, url)
    expectReduced(res, SMALL_LIMIT, 3)
    const capabilities = (await (await fetch(`${url}/capabilities`)).json()) as {
      limits: { max_png_pixels: number }
    }
    expect(capabilities.limits.max_png_pixels).toBe(SMALL_LIMIT)
  })

  test('a limit just between the real PNG size and the rounded-up estimate is never exceeded', async () => {
    // Measure the real PNG at scale 3 and the server's rounding margin first.
    const code = gridDiagram(2, 3, 151, 37)
    const probe = await postRender({ code, format: 'png' })
    expect(probe.status).toBe(200)
    const actual = numberHeader(probe, 'x-image-width') * numberHeader(probe, 'x-image-height')
    const estimate =
      (Math.ceil(numberHeader(probe, 'x-diagram-width')) + 1) * 3 *
      ((Math.ceil(numberHeader(probe, 'x-diagram-height')) + 1) * 3)
    expect(estimate).toBeGreaterThanOrEqual(actual)
    const limit = Math.floor((actual + estimate) / 2)

    const url = await startContainer({
      image: requireEnv('E2E_IMAGE'),
      name: EDGE_CONTAINER,
      port: EDGE_PORT,
      env: { MAX_PNG_PIXELS: String(limit) }
    })
    const res = await postRender({ code, format: 'png' }, url)
    expect(res.status).toBe(200)
    const png = readPngSize(res.body)
    expect(png.width * png.height).toBeLessThanOrEqual(limit)
    // When the scale was lowered, the header and the warning say so.
    const scale = numberHeader(res, 'x-image-scale')
    if (scale !== 3) {
      expect(res.warnings.find((w) => w.code === 'png_scale_reduced')?.value).toBe(`3->${scale}`)
    }
  })
})
