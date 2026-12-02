/**
 * A5: success responses carry size headers (diagram vs PNG pixels) and the
 * warning header (code, field, message, hint).
 */
import { describe, expect, test } from 'vitest'

import { readPngSize, readSvgViewBox } from '../helpers/imageInspect.js'
import { numberHeader, postRender } from './helpers.js'

const CODE = 'flowchart LR\n  A["開始"] --> B{"判定"}\n  B -->|Yes| C["完了"]'

describe('A5 size and warning headers', () => {
  test('SVG: X-Diagram-* matches the returned viewBox; no PNG headers', async () => {
    const res = await postRender({ code: CODE, format: 'svg' })
    expect(res.status).toBe(200)
    const viewBox = readSvgViewBox(res.text)
    expect(numberHeader(res, 'x-diagram-width')).toBeCloseTo(viewBox.width, 1)
    expect(numberHeader(res, 'x-diagram-height')).toBeCloseTo(viewBox.height, 1)
    expect(res.headers.get('x-image-width')).toBeNull()
    expect(res.headers.get('x-image-scale')).toBeNull()
  })

  test('PNG: X-Image-* matches the PNG header, X-Diagram-* matches the SVG viewBox', async () => {
    const svg = await postRender({ code: CODE, format: 'svg' })
    const viewBox = readSvgViewBox(svg.text)
    const res = await postRender({ code: CODE, format: 'png', scale: 2 })
    expect(res.status).toBe(200)
    const png = readPngSize(res.body)
    expect(numberHeader(res, 'x-image-width')).toBe(png.width)
    expect(numberHeader(res, 'x-image-height')).toBe(png.height)
    expect(numberHeader(res, 'x-image-scale')).toBe(2)
    expect(numberHeader(res, 'x-diagram-width')).toBeCloseTo(viewBox.width, 1)
    expect(numberHeader(res, 'x-diagram-height')).toBeCloseTo(viewBox.height, 1)
  })

  test('an unknown setting is reported as unknown_key with field and hint', async () => {
    const res = await postRender({
      code: CODE,
      format: 'svg',
      mermaid_config: { notARealSetting: true }
    })
    expect(res.status).toBe(200)
    const warning = res.warnings.find((w) => w.code === 'unknown_key')
    expect(warning).toBeDefined()
    expect(warning?.field).toBe('mermaid_config.notARealSetting')
    expect(warning?.hint.length).toBeGreaterThan(0)
    expect(warning?.message.length).toBeGreaterThan(0)
  })

  test('no warnings gives []', async () => {
    const res = await postRender({ code: CODE, format: 'png' })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-render-warnings')).toBe('[]')
  })
})
