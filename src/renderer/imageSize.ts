/** Size readers for rendered images. */

export interface Size {
  width: number
  height: number
}

/** Width/height of the root <svg> viewBox (CSS px). Returns null when missing. */
export function readSvgViewBoxSize(svg: string): Size | null {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0]
  if (!root) return null
  const match =
    /\sviewBox=["']\s*(-?[\d.eE+-]+)[\s,]+(-?[\d.eE+-]+)[\s,]+([\d.eE+-]+)[\s,]+([\d.eE+-]+)\s*["']/i.exec(
      root
    )
  if (!match) return null
  const width = Number(match[3])
  const height = Number(match[4])
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null
  return { width, height }
}

/** Pixel size from the PNG IHDR chunk. Returns null when the data is not a PNG. */
export function readPngSize(png: Buffer): Size | null {
  if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) return null
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}
