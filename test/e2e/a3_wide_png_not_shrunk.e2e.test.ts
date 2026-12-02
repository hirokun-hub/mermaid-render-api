/**
 * A3: a diagram wider than 784 CSS px is not shrunk in PNG (no options).
 */
import { describe, expect, test } from 'vitest'

import { readPngSize } from '../helpers/imageInspect.js'
import { numberHeader, postRender, WIDE_FLOWCHART } from './helpers.js'

describe('A3 wide PNG is not shrunk', () => {
  test('PNG width = X-Diagram-Width x 3 (±4px) for a diagram wider than 784px', async () => {
    const res = await postRender({ code: WIDE_FLOWCHART, format: 'png' })
    expect(res.status).toBe(200)
    const diagramWidth = numberHeader(res, 'x-diagram-width')
    expect(diagramWidth).toBeGreaterThan(784)
    const png = readPngSize(res.body)
    expect(Math.abs(png.width - diagramWidth * 3)).toBeLessThanOrEqual(4)
    expect(numberHeader(res, 'x-image-scale')).toBe(3)
  })
})
