import { describe, expect, test } from 'vitest'

import {
  estimatePngPixels,
  planPngScale
} from '../../src/renderer/pngScalePlanner.js'

describe('estimatePngPixels', () => {
  test('rounds each side up like the screenshot clip does', () => {
    // Measured: viewBox 777.2 x 381.25 at scale 3 gave 2,334 x 1,143 or so;
    // the estimate must never be smaller than the real image.
    const est = estimatePngPixels(777.2, 381.25, 3)
    expect(est.width).toBeGreaterThanOrEqual(2334)
    expect(est.height).toBeGreaterThanOrEqual(1143)
    expect(est.pixels).toBe(est.width * est.height)
  })
})

describe('planPngScale', () => {
  const maxPixels = 12_000_000

  test('keeps the requested scale when it fits', () => {
    expect(
      planPngScale({ diagramWidth: 800, diagramHeight: 400, requestedScale: 3, maxPixels })
    ).toEqual({ appliedScale: 3, reduced: false })
  })

  test('steps down by whole numbers first', () => {
    // 1500 x 1000 at 3 = 13.5M (too big), at 2 = 6M (fits)
    expect(
      planPngScale({ diagramWidth: 1500, diagramHeight: 1000, requestedScale: 3, maxPixels })
    ).toEqual({ appliedScale: 2, reduced: true })
  })

  test('uses a fractional scale below 1 when even 1 does not fit', () => {
    const plan = planPngScale({
      diagramWidth: 5000,
      diagramHeight: 4000,
      requestedScale: 3,
      maxPixels
    })
    expect(plan.reduced).toBe(true)
    expect(plan.appliedScale).toBeLessThan(1)
    expect(plan.appliedScale).toBeGreaterThan(0.7)
    // three decimals at most
    expect(Math.round(plan.appliedScale * 1000) / 1000).toBe(plan.appliedScale)
    expect(estimatePngPixels(5000, 4000, plan.appliedScale).pixels).toBeLessThanOrEqual(maxPixels)
  })

  test('the estimate of the chosen scale is always within the limit', () => {
    for (const [w, h] of [
      [3999.5, 1000.2],
      [2000.1, 2000.1],
      [784.6, 9000.9],
      [12000, 300]
    ]) {
      for (const requestedScale of [1, 2, 3, 4]) {
        const plan = planPngScale({ diagramWidth: w, diagramHeight: h, requestedScale, maxPixels })
        expect(estimatePngPixels(w, h, plan.appliedScale).pixels).toBeLessThanOrEqual(maxPixels)
        expect(plan.appliedScale).toBeLessThanOrEqual(requestedScale)
        expect(plan.reduced).toBe(plan.appliedScale !== requestedScale)
      }
    }
  })

  test('respects a smaller limit given by the operator', () => {
    expect(
      planPngScale({ diagramWidth: 400, diagramHeight: 300, requestedScale: 3, maxPixels: 500_000 })
    ).toEqual({ appliedScale: 2, reduced: true })
  })
})
