import { renderMermaid } from '@mermaid-js/mermaid-cli'

import type { BrowserContext } from 'puppeteer'

import { DEFAULT_PNG_SCALE, MAX_PNG_PIXELS } from '../config.js'
import { extractMermaidError } from '../utils/extractMermaidError.js'
import { WarningCode, type Warning } from '../utils/warnings.js'
import { BrowserPool, BrowserPoolError } from './browserPool.js'
import { readPngSize, readSvgViewBoxSize, type Size } from './imageSize.js'
import type {
  MermaidRendererAdapter,
  RendererCloseOptions,
  RenderInput,
  RenderResult,
  RendererPoolStats
} from './mermaidRendererAdapter.js'
import { applyPostProcess, buildSvgId } from './postProcess.js'
import { planPngScale, reduceScaleForActualPixels } from './pngScalePlanner.js'

/**
 * The page body has an 8px margin on each side. Making the viewport exactly
 * "diagram width + body margins" lets the SVG keep its own width (no shrink),
 * while diagrams that size themselves to the container (gantt) keep the
 * same width as in the measuring render.
 */
const BODY_MARGIN_TOTAL_PX = 16
const DEFAULT_VIEWPORT_HEIGHT = 600

export class ProgrammaticAdapter implements MermaidRendererAdapter {
  private started = false

  constructor(private readonly pool = new BrowserPool()) {}

  async ready(): Promise<void> {
    await this.pool.start()
    this.started = true
  }

  async render(input: RenderInput): Promise<RenderResult> {
    let queueMs = 0
    try {
      if (!this.started) {
        throw new BrowserPoolError('browser pool is not initialized')
      }

      const acquireStart = Date.now()
      const context = await this.pool.acquire()
      queueMs = Date.now() - acquireStart
      let shouldRelease = true

      try {
        const rendered = await withTimeout(
          this.renderInContext(context, input),
          input.timeoutMs
        )
        const postProcessed = applyPostProcess({
          requestId: input.requestId,
          data: rendered.data,
          format: input.format,
          postProcess: input.postProcess
        })

        return {
          success: true,
          data: postProcessed.data,
          queueMs,
          postProcessMs: postProcessed.durationMs,
          exitCode: 0,
          diagramWidth: rendered.diagram?.width,
          diagramHeight: rendered.diagram?.height,
          imageWidth: rendered.image?.width,
          imageHeight: rendered.image?.height,
          imageScale: rendered.imageScale,
          warnings: rendered.warnings
        }
      } catch (error) {
        shouldRelease = false

        if (error instanceof RenderTimeoutError) {
          this.pool.recordTimeout(context)
          return {
            success: false,
            errorType: 'timeout',
            queueMs,
            errorMessage: 'render timed out',
            rawErrorText: 'render timed out',
            exitCode: null,
            line: null
          }
        }

        this.pool.discard(context)
        const rawErrorText = errorToRawText(error)
        const extracted = extractMermaidError(rawErrorText)
        return {
          success: false,
          rawErrorText,
          errorType: extracted.errorType,
          queueMs,
          errorMessage: extracted.errorMessage,
          line: extracted.line,
          exitCode: null
        }
      } finally {
        if (shouldRelease) this.pool.release(context)
      }
    } catch (error) {
      if (error instanceof BrowserPoolError) {
        return {
          success: false,
          errorType: error.errorType,
          queueMs,
          errorMessage: error.message,
          rawErrorText: error.message,
          exitCode: null,
          line: null,
          retryReason: error.reason
        }
      }

      const rawErrorText = errorToRawText(error)
      return {
        success: false,
        errorType: 'render_error',
        queueMs,
        errorMessage: rawErrorText,
        rawErrorText,
        exitCode: null,
        line: null
      }
    }
  }

  /**
   * SVG: one render. PNG: render the SVG first to measure the diagram, decide
   * the scale within the pixel limit, then take the PNG (and once more with a
   * smaller scale if the real PNG still exceeds the limit). All of it runs
   * inside one timeout (see render()).
   */
  private async renderInContext(
    context: BrowserContext,
    input: RenderInput
  ): Promise<RenderedImage> {
    const baseOptions = {
      backgroundColor: input.backgroundColor ?? 'transparent',
      mermaidConfig: input.mermaidConfig as never,
      svgId: input.svgId ?? buildSvgId(input.requestId, input.postProcess)
    }

    const svg = await renderMermaid(context, input.code, 'svg', baseOptions)
    const svgData = normalizeRenderedData(svg.data)
    const diagram = readSvgViewBoxSize(svgData.toString('utf8')) ?? undefined
    if (input.format === 'svg') {
      return { data: svgData, diagram, warnings: [] }
    }

    const requestedScale = input.scale ?? DEFAULT_PNG_SCALE
    const warnings: Warning[] = []
    let scale = requestedScale
    if (diagram) {
      scale = planPngScale({
        diagramWidth: diagram.width,
        diagramHeight: diagram.height,
        requestedScale,
        maxPixels: MAX_PNG_PIXELS
      }).appliedScale
    }

    const takePng = async (deviceScaleFactor: number) => {
      const rendered = await renderMermaid(context, input.code, 'png', {
        ...baseOptions,
        viewport: {
          width: diagram
            ? Math.ceil(diagram.width) + BODY_MARGIN_TOTAL_PX
            : LEGACY_VIEWPORT_WIDTH,
          height: DEFAULT_VIEWPORT_HEIGHT,
          deviceScaleFactor
        }
      })
      const data = normalizeRenderedData(rendered.data)
      return { data, size: readPngSize(data) }
    }

    let png = await takePng(scale)
    if (png.size && png.size.width * png.size.height > MAX_PNG_PIXELS) {
      scale = reduceScaleForActualPixels({
        appliedScale: scale,
        actualPixels: png.size.width * png.size.height,
        maxPixels: MAX_PNG_PIXELS
      })
      png = await takePng(scale)
      if (png.size && png.size.width * png.size.height > MAX_PNG_PIXELS) {
        throw new Error(
          `PNG exceeds the pixel limit of ${MAX_PNG_PIXELS} even at scale ${scale}`
        )
      }
    }

    if (scale !== requestedScale) {
      warnings.push({
        code: WarningCode.PngScaleReduced,
        detail: { requested: requestedScale, applied: scale }
      })
    }

    return {
      data: png.data,
      diagram,
      image: png.size ?? undefined,
      imageScale: scale,
      warnings
    }
  }

  async close(options: RendererCloseOptions = {}): Promise<void> {
    await this.pool.close(options)
    this.started = false
  }

  async healthCheck(): Promise<boolean> {
    if (!this.started) return false
    return this.pool.healthCheck()
  }

  isPoolReady(): boolean {
    return this.started && this.pool.isReady()
  }

  getPoolStats(): RendererPoolStats {
    const stats = this.pool.getStats()
    return {
      inUse: stats.inUse,
      queued: stats.queued,
      browserRestartsTotal: stats.browserRestartsTotal,
      renderTimeoutsTotal: stats.renderTimeoutsTotal,
      lastRestartReason: stats.lastRestartReason
    }
  }
}

/** Viewport width used before the diagram size was known (kept as a fallback). */
const LEGACY_VIEWPORT_WIDTH = 800

interface RenderedImage {
  data: Buffer
  diagram?: Size
  image?: Size
  imageScale?: number
  warnings: Warning[]
}

class RenderTimeoutError extends Error {
  constructor() {
    super('render timed out')
    this.name = 'RenderTimeoutError'
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new RenderTimeoutError()), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function normalizeRenderedData(data: Uint8Array | Buffer): Buffer {
  return Buffer.isBuffer(data) ? data : Buffer.from(data)
}

function errorToRawText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
