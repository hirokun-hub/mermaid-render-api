/**
 * Decides the PNG scale (device scale factor) from the diagram size so that
 * the PNG stays within the pixel limit.
 */

export interface PngScalePlanInput {
  /** Diagram size in CSS px (SVG viewBox). */
  diagramWidth: number
  diagramHeight: number
  requestedScale: number
  maxPixels: number
}

export interface PngScalePlan {
  appliedScale: number
  reduced: boolean
}

export interface PngPixelEstimate {
  width: number
  height: number
  pixels: number
}

/**
 * The screenshot clip rounds each side of the SVG box up to whole CSS px, so
 * the PNG can be larger than viewBox x scale. One extra CSS px per side
 * covers the box being a fraction larger than the viewBox. The real size is
 * checked after rendering as well (see ProgrammaticAdapter).
 */
const CLIP_ROUNDING_MARGIN_PX = 1

export function estimatePngPixels(
  diagramWidth: number,
  diagramHeight: number,
  scale: number
): PngPixelEstimate {
  const width = Math.ceil((Math.ceil(diagramWidth) + CLIP_ROUNDING_MARGIN_PX) * scale)
  const height = Math.ceil((Math.ceil(diagramHeight) + CLIP_ROUNDING_MARGIN_PX) * scale)
  return { width, height, pixels: width * height }
}

export function planPngScale(input: PngScalePlanInput): PngScalePlan {
  const { diagramWidth, diagramHeight, requestedScale, maxPixels } = input
  const fits = (scale: number) =>
    estimatePngPixels(diagramWidth, diagramHeight, scale).pixels <= maxPixels

  if (fits(requestedScale)) {
    return { appliedScale: requestedScale, reduced: false }
  }

  for (let scale = Math.ceil(requestedScale) - 1; scale >= 1; scale -= 1) {
    if (fits(scale)) return { appliedScale: scale, reduced: true }
  }

  const area =
    (Math.ceil(diagramWidth) + CLIP_ROUNDING_MARGIN_PX) *
    (Math.ceil(diagramHeight) + CLIP_ROUNDING_MARGIN_PX)
  let scale = floorTo3(Math.sqrt(maxPixels / area))
  while (scale > 0.001 && !fits(scale)) {
    scale = floorTo3(scale - 0.001)
  }
  return { appliedScale: Math.max(scale, 0.001), reduced: true }
}

/** Next smaller scale when the real PNG still exceeded the limit. */
export function reduceScaleForActualPixels(input: {
  appliedScale: number
  actualPixels: number
  maxPixels: number
}): number {
  const byRatio = floorTo3(
    input.appliedScale * Math.sqrt(input.maxPixels / input.actualPixels) * 0.99
  )
  const stepDown = input.appliedScale > 1 ? Math.ceil(input.appliedScale) - 1 : input.appliedScale
  return Math.max(0.001, Math.min(byRatio, stepDown))
}

function floorTo3(value: number): number {
  return Math.floor(value * 1000 + 1e-9) / 1000
}
