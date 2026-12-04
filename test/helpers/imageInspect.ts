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

/**
 * Where the text of one node sits inside its shape (CSS px, measured in the
 * browser). left/right/top/bottom = space between the text and the shape's
 * outer box; negative = the text sticks out.
 */
export interface LabelFit {
  text: string
  shape: string
  left: number
  right: number
  top: number
  bottom: number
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
  async rasterizeSvg(svg: string, size?: SvgSize, deviceScaleFactor = 1): Promise<Buffer> {
    const box = size ?? readSvgViewBox(svg)
    const width = Math.max(1, Math.ceil(box.width))
    const height = Math.max(1, Math.ceil(box.height))
    await this.page.setViewport({ width, height, deviceScaleFactor })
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

  /**
   * PNG that shows where two images differ: the first image faded, with
   * differing pixels in red. Used by the render catalog to point at changes.
   */
  async diffMask(a: Buffer, b: Buffer, tolerance = 8): Promise<Buffer> {
    return this.canvasResult(`(${DIFF_MASK_IN_PAGE})(${JSON.stringify(toDataUrl(a))}, ${JSON.stringify(toDataUrl(b))}, ${tolerance})`)
  }

  /** Shrinks a PNG to at most maxWidth px wide (kept as is when smaller). */
  async shrinkPng(png: Buffer, maxWidth: number): Promise<Buffer> {
    return this.canvasResult(`(${SHRINK_IN_PAGE})(${JSON.stringify(toDataUrl(png))}, ${maxWidth})`)
  }

  /** Cuts out a rectangle (in image pixels) of a PNG. */
  async cropPng(png: Buffer, x: number, y: number, width: number, height: number): Promise<Buffer> {
    return this.canvasResult(
      `(${CROP_IN_PAGE})(${JSON.stringify(toDataUrl(png))}, ${x}, ${y}, ${width}, ${height})`
    )
  }

  private async canvasResult(expression: string): Promise<Buffer> {
    const dataUrl = (await this.page.evaluate(expression)) as string
    return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  }

  /**
   * Puts the SVG into the page (inline, so its parts can be measured) and
   * returns, for every node with text, how much room the text has inside the
   * node's largest shape. The glyphs are measured, not the label box, so the
   * result is the space a reader actually sees.
   */
  async measureLabelFit(svg: string, viewportWidth: number): Promise<LabelFit[]> {
    await this.page.setViewport({ width: Math.max(1, Math.ceil(viewportWidth)), height: 600, deviceScaleFactor: 1 })
    await this.page.setContent('<!doctype html><html><body style="margin:0"></body></html>')
    return this.page.evaluate(`(${LABEL_FIT_IN_PAGE})(${JSON.stringify(svg)})`) as Promise<LabelFit[]>
  }

  /**
   * Counts opaque pixels close to one color (each channel within `tolerance`).
   * Used by the styling probes: they paint with a marker color and look for it.
   */
  async countPixelsNear(png: Buffer, color: { r: number; g: number; b: number }, tolerance = 60): Promise<number> {
    return this.page.evaluate(
      `(${COUNT_NEAR_IN_PAGE})(${JSON.stringify(toDataUrl(png))}, ${color.r}, ${color.g}, ${color.b}, ${tolerance})`
    ) as Promise<number>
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

const COUNT_NEAR_IN_PAGE = `async function (src, r, g, b, tol) {
  var img = await (${LOAD_IMAGE_IN_PAGE})(src)
  var canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  var ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  var d = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  var count = 0
  for (var i = 0; i < d.length; i += 4) {
    if (d[i + 3] >= 128 && Math.abs(d[i] - r) <= tol && Math.abs(d[i + 1] - g) <= tol && Math.abs(d[i + 2] - b) <= tol) {
      count += 1
    }
  }
  return count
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

const DIFF_MASK_IN_PAGE = `async function (srcA, srcB, tol) {
  var load = ${LOAD_IMAGE_IN_PAGE}
  var imgs = await Promise.all([load(srcA), load(srcB)])
  var width = Math.max(imgs[0].naturalWidth, imgs[1].naturalWidth)
  var height = Math.max(imgs[0].naturalHeight, imgs[1].naturalHeight)
  function pixels(img) {
    var c = document.createElement('canvas')
    c.width = width
    c.height = height
    c.getContext('2d').drawImage(img, 0, 0)
    return c.getContext('2d').getImageData(0, 0, width, height).data
  }
  var pa = pixels(imgs[0])
  var pb = pixels(imgs[1])
  var out = document.createElement('canvas')
  out.width = width
  out.height = height
  var ctx = out.getContext('2d')
  var data = ctx.createImageData(width, height)
  for (var i = 0; i < pa.length; i += 4) {
    var differs = Math.abs(pa[i] - pb[i]) > tol || Math.abs(pa[i + 1] - pb[i + 1]) > tol ||
      Math.abs(pa[i + 2] - pb[i + 2]) > tol || Math.abs(pa[i + 3] - pb[i + 3]) > tol
    if (differs) {
      data.data[i] = 230; data.data[i + 1] = 0; data.data[i + 2] = 0; data.data[i + 3] = 255
    } else {
      var gray = 255 - Math.round((255 - (pa[i] + pa[i + 1] + pa[i + 2]) / 3) * (pa[i + 3] / 255) * 0.25)
      data.data[i] = gray; data.data[i + 1] = gray; data.data[i + 2] = gray; data.data[i + 3] = 255
    }
  }
  ctx.putImageData(data, 0, 0)
  return out.toDataURL('image/png')
}`

const LABEL_FIT_IN_PAGE = `async function (svgText) {
  document.body.innerHTML = svgText
  await document.fonts.ready
  var svg = document.querySelector('svg')
  if (!svg) return []
  var out = []
  svg.querySelectorAll('g.node').forEach(function (node) {
    var shape = null
    var shapeRect = null
    node.querySelectorAll('rect, polygon, path, circle, ellipse').forEach(function (el) {
      if (el.closest('foreignObject') || el.closest('.label')) return
      var r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return
      if (!shapeRect || r.width * r.height > shapeRect.width * shapeRect.height) { shape = el; shapeRect = r }
    })
    if (!shape) return
    var walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    var box = null
    var text = ''
    while (walker.nextNode()) {
      var t = walker.currentNode
      if (!t.textContent.trim()) continue
      if (t.parentElement && t.parentElement.closest('style')) continue
      var range = document.createRange()
      range.selectNodeContents(t)
      Array.prototype.forEach.call(range.getClientRects(), function (r) {
        if (r.width < 0.5 || r.height < 0.5) return
        box = box
          ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top), right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
          : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      })
      text += t.textContent.trim()
    }
    if (!box) return
    out.push({
      text: text.slice(0, 16),
      shape: shape.tagName,
      left: box.left - shapeRect.left,
      right: shapeRect.right - box.right,
      top: box.top - shapeRect.top,
      bottom: shapeRect.bottom - box.bottom
    })
  })
  return out
}`

const SHRINK_IN_PAGE = `async function (src, maxWidth) {
  var img = await (${LOAD_IMAGE_IN_PAGE})(src)
  var ratio = Math.min(1, maxWidth / img.naturalWidth)
  var c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * ratio))
  c.height = Math.max(1, Math.round(img.naturalHeight * ratio))
  var ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}`

const CROP_IN_PAGE = `async function (src, x, y, w, h) {
  var img = await (${LOAD_IMAGE_IN_PAGE})(src)
  var c = document.createElement('canvas')
  c.width = w
  c.height = h
  c.getContext('2d').drawImage(img, x, y, w, h, 0, 0, w, h)
  return c.toDataURL('image/png')
}`

function toDataUrl(png: Buffer): string {
  return `data:image/png;base64,${png.toString('base64')}`
}
