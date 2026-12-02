/**
 * Image helpers shared by e2e tests and scripts/render-compare.ts.
 * Uses the Puppeteer that is already a dependency (no new packages).
 */
import puppeteer, { type Browser, type Page } from 'puppeteer'

export interface SvgSize {
  width: number
  height: number
}

/** Reads the root SVG viewBox width/height. */
export function readSvgViewBox(svg: string): SvgSize {
  const root = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? ''
  const match = /viewBox=["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([-\d.e]+)[\s,]+([-\d.e]+)\s*["']/i.exec(root)
  if (!match) throw new Error('viewBox not found in SVG')
  return { width: parseFloat(match[1]), height: parseFloat(match[2]) }
}

/** Reads width/height from the PNG IHDR chunk. */
export function readPngSize(png: Buffer): SvgSize {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

/** Width/height of every foreignObject (label box) in document order. */
export function readLabelBoxes(svg: string): SvgSize[] {
  const boxes: SvgSize[] = []
  for (const match of svg.matchAll(/<foreignObject\b([^>]*)>/gi)) {
    const attrs = match[1]
    const w = /\swidth=["']([-\d.e]+)/i.exec(attrs)
    const h = /\sheight=["']([-\d.e]+)/i.exec(attrs)
    boxes.push({ width: w ? parseFloat(w[1]) : 0, height: h ? parseFloat(h[1]) : 0 })
  }
  return boxes
}

export interface PixelDiff {
  differing: number
  total: number
  ratio: number
}

export interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

export class ImageInspector {
  private constructor(
    private readonly browser: Browser,
    private readonly page: Page
  ) {}

  static async launch(): Promise<ImageInspector> {
    const browser = await puppeteer.launch({
      headless: 'shell',
      args: ['--disable-gpu', '--font-render-hinting=none']
    })
    const page = await browser.newPage()
    // Block every network request: inputs are data: URLs only.
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      if (request.url().startsWith('data:') || request.url() === 'about:blank') {
        void request.continue()
      } else {
        void request.abort()
      }
    })
    return new ImageInspector(browser, page)
  }

  async close(): Promise<void> {
    await this.browser.close()
  }

  /**
   * Shows the SVG as an image (<img>) at 1x of its viewBox size and returns
   * a PNG screenshot with a transparent page background.
   */
  async rasterizeSvg(svg: string, size?: SvgSize): Promise<Buffer> {
    const box = size ?? readSvgViewBox(svg)
    const width = Math.max(1, Math.ceil(box.width))
    const height = Math.max(1, Math.ceil(box.height))
    await this.page.setViewport({ width, height, deviceScaleFactor: 1 })
    const src = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`
    await this.page.setContent(
      `<!doctype html><html><body style="margin:0;background:transparent">` +
        `<img id="img" src="${src}" style="display:block;width:${width}px;height:${height}px"></body></html>`
    )
    await this.page.waitForFunction(
      "document.getElementById('img') !== null && document.getElementById('img').complete"
    )
    const shot = await this.page.screenshot({
      type: 'png',
      omitBackground: true,
      clip: { x: 0, y: 0, width, height }
    })
    return Buffer.from(shot)
  }

  /** Counts pixels whose RGBA channels differ by more than `tolerance`. */
  async diffPngs(a: Buffer, b: Buffer, tolerance = 8): Promise<PixelDiff> {
    // Passed as a string so the TypeScript loader cannot inject helpers
    // (such as __name) that do not exist in the page.
    return this.page.evaluate(
      `(${DIFF_PNGS_IN_PAGE})(${JSON.stringify(toDataUrl(a))}, ${JSON.stringify(toDataUrl(b))}, ${tolerance})`
    ) as Promise<PixelDiff>
  }

  /** RGBA of the four corner pixels (top-left, top-right, bottom-left, bottom-right). */
  async cornerPixels(png: Buffer): Promise<Rgba[]> {
    return this.page.evaluate(
      `(${CORNER_PIXELS_IN_PAGE})(${JSON.stringify(toDataUrl(png))})`
    ) as Promise<Rgba[]>
  }
}

const LOAD_IMAGE_IN_PAGE = `function (src) {
  return new Promise(function (resolve, reject) {
    var img = new Image()
    img.onload = function () { resolve(img) }
    img.onerror = function () { reject(new Error('image load failed')) }
    img.src = src
  })
}`

const DIFF_PNGS_IN_PAGE = `async function (srcA, srcB, tol) {
  var load = ${LOAD_IMAGE_IN_PAGE}
  var imgs = await Promise.all([load(srcA), load(srcB)])
  var width = Math.max(imgs[0].naturalWidth, imgs[1].naturalWidth)
  var height = Math.max(imgs[0].naturalHeight, imgs[1].naturalHeight)
  function pixels(img) {
    var canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    var ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    return ctx.getImageData(0, 0, width, height).data
  }
  var pa = pixels(imgs[0])
  var pb = pixels(imgs[1])
  var differing = 0
  for (var i = 0; i < pa.length; i += 4) {
    if (Math.abs(pa[i] - pb[i]) > tol || Math.abs(pa[i + 1] - pb[i + 1]) > tol ||
        Math.abs(pa[i + 2] - pb[i + 2]) > tol || Math.abs(pa[i + 3] - pb[i + 3]) > tol) {
      differing += 1
    }
  }
  var total = width * height
  return { differing: differing, total: total, ratio: total === 0 ? 0 : differing / total }
}`

const CORNER_PIXELS_IN_PAGE = `async function (src) {
  var img = await (${LOAD_IMAGE_IN_PAGE})(src)
  var canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  var ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  var w = img.naturalWidth - 1
  var h = img.naturalHeight - 1
  return [[0, 0], [w, 0], [0, h], [w, h]].map(function (p) {
    var d = ctx.getImageData(p[0], p[1], 1, 1).data
    return { r: d[0], g: d[1], b: d[2], a: d[3] }
  })
}`

function toDataUrl(png: Buffer): string {
  return `data:image/png;base64,${png.toString('base64')}`
}
