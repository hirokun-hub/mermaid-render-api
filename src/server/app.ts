import express, { NextFunction, Request, Response } from 'express'

import {
  BODY_LIMIT_BYTES,
  buildRequestMermaidConfig,
  CONTENT_TYPE_MAP,
  DEFAULT_FORMAT,
  RATE_LIMIT_MAX_INFLIGHT
} from '../config.js'
import { generateRequestId } from '../utils/requestId.js'
import { logRequest, logResponse, logError } from '../utils/logger.js'
import { validateRenderRequest } from '../validation/inputValidator.js'
import { RateLimiter } from '../limiter/rateLimiter.js'
import { createRenderer } from '../renderer/createRenderer.js'
import { collectDeclaredFontFamilies } from '../renderer/declaredFonts.js'
import {
  findMissingFontFamilies,
  loadInstalledFontFamilies
} from '../renderer/fontCatalog.js'
import { removeFrontmatterTitle } from '../renderer/frontmatterTitle.js'
import { registerCapabilitiesRoute } from './capabilities.js'
import { formatWarningsHeader } from './warningHeader.js'
import type {
  RenderErrorType,
  RendererCloseOptions
} from '../renderer/mermaidRendererAdapter.js'
import { WarningCode, WarningCollector } from '../utils/warnings.js'
import {
  buildErrorResponse,
  retryAfterFor
} from './errorResponse.js'
import {
  observability,
  registerObservabilityRoutes,
  type RenderLogResult
} from './observability.js'
import type { RetryAfterReason } from './errorResponse.js'

const app = express()
const renderer = createRenderer()
const rateLimiter = new RateLimiter(RATE_LIMIT_MAX_INFLIGHT)

observability.setPoolStatsProvider(() => renderer.getPoolStats?.() ?? null)

registerObservabilityRoutes(app, {
  isPoolReady: async () => renderer.isPoolReady?.() ?? false
})

registerCapabilitiesRoute(app)

app.use(express.json({ limit: BODY_LIMIT_BYTES, strict: true }))

app.post('/render', async (req: Request, res: Response) => {
  const requestId = generateRequestId()
  const start = Date.now()
  let renderStart = start
  let renderMs = 0
  let postProcessMs = 0
  let acquired = false
  let result: RenderLogResult = 'ok'
  let queueMs = 0
  let errorField: string | null = null
  let errorConstraint: string | null = null

  const warnings = new WarningCollector()

  const validation = validateRenderRequest({
    code: req.body.code,
    format: req.body.format,
    timeout_ms: req.body.timeout_ms,
    mermaid_config: req.body.mermaid_config,
    post_process: req.body.post_process,
    scale: req.body.scale,
    hide_title: req.body.hide_title,
    background_color: req.body.background_color
  })

  const requestedFormat = validation.requestedFormat
  const normalizedFormat = validation.normalizedFormat
  for (const warning of validation.warnings) {
    warnings.add(warning.code, warning.detail)
  }
  addSvgOnlyPostProcessWarningForPng(normalizedFormat, validation, warnings)

  const sendError = (
    type: RenderErrorType,
    status: number,
    stderr: string,
    code: number | null,
    extras: Record<string, unknown> = {}
  ) => {
    result = type
    errorField = (extras.error_field as string | null | undefined) ?? null
    errorConstraint =
      (extras.error_constraint as string | null | undefined) ?? null
    const response = buildErrorResponse({
      requestId,
      errorType: type,
      statusCode: status,
      stderr,
      exitCode: code,
      format: requestedFormat,
      errorMessage: (extras.error_message as string | null | undefined) ?? null,
      line: (extras.line as number | null | undefined) ?? null,
      errorField: (extras.error_field as string | null | undefined) ?? null,
      errorConstraint:
        (extras.error_constraint as string | null | undefined) ?? null
    })
    const responseBuilder = res
      .status(status)
      .set('Content-Type', 'application/json')
      .set('X-Request-Id', requestId)

    const retryAfter = retryAfterFor(
      type,
      (extras.retry_reason as RetryAfterReason | undefined) ?? undefined
    )
    if (retryAfter) {
      responseBuilder.set('Retry-After', retryAfter)
    }

    responseBuilder.json(response)
  }

  if (!validation.valid) {
    const error = validation.error ?? {
      type: 'invalid_request',
      message: 'invalid_request',
      status_code: 400,
      stderr: '',
      exit_code: null,
      error_field: null,
      error_constraint: null
    }
    sendError('invalid_request', 400, error.stderr, null, {
      error_message: error.message,
      error_field: error.error_field,
      error_constraint: error.error_constraint
    })
    const duration = Date.now() - start
    observeRenderRequest({
      requestId,
      format: requestedFormat,
      code: req.body.code,
      totalMs: duration,
      renderMs,
      queueMs,
      postProcessMs,
      result,
      warnings,
      errorField,
      errorConstraint
    })
    return
  }

  const allowed = await rateLimiter.acquire()
  acquired = allowed
  if (!allowed) {
    sendError('rate_limited', 429, '', null)
    const duration = Date.now() - start
    observeRenderRequest({
      requestId,
      format: normalizedFormat,
      code: req.body.code,
      totalMs: duration,
      renderMs,
      queueMs,
      postProcessMs,
      result,
      warnings,
      errorField,
      errorConstraint
    })
    return
  }

  try {
    const mermaidConfig = buildRequestMermaidConfig(
      validation.mermaidConfig,
      warnings
    )
    const code = prepareCode(req.body.code as string, validation, warnings)
    renderStart = Date.now()
    const renderResult = await renderer.render({
      requestId,
      code,
      format: normalizedFormat,
      timeoutMs: validation.timeoutMs,
      scale: normalizedFormat === 'png' ? validation.scale : undefined,
      mermaidConfig,
      postProcess: validation.postProcess,
      backgroundColor: validation.backgroundColor
    })
    queueMs = renderResult.queueMs ?? 0
    renderMs = Date.now() - renderStart
    postProcessMs = renderResult.postProcessMs ?? 0

    if (!renderResult.success) {
      const status =
        renderResult.errorType === 'timeout'
          ? 504
          : renderResult.errorType === 'service_unavailable'
            ? 503
          : renderResult.errorType === 'parse_error'
            ? 400
            : 500
      sendError(
        renderResult.errorType ?? 'render_error',
        status,
        renderResult.rawErrorText ?? '',
        renderResult.exitCode ?? null,
        {
          error_message: renderResult.errorMessage ?? null,
          line: renderResult.line ?? null,
          error_field: renderResult.errorField ?? null,
          error_constraint: renderResult.errorConstraint ?? null,
          retry_reason: renderResult.retryReason
        }
      )
      return
    }

    for (const warning of renderResult.warnings ?? []) {
      warnings.add(warning.code, warning.detail)
    }
    res
      .status(200)
      .set('Content-Type', CONTENT_TYPE_MAP[normalizedFormat])
      .set('X-Request-Id', requestId)
      .set(buildSizeHeaders(renderResult))
      .set('X-Render-Warnings', formatWarningsHeader(warnings.list()))
      .send(renderResult.data)
  } catch (error) {
    result = 'render_error'
    logError(requestId, error as Error, null, { stage: 'render' })
    sendError('render_error', 500, '', null)
  } finally {
    if (acquired) {
      rateLimiter.release()
    }
    const duration = Date.now() - start
    observeRenderRequest({
      requestId,
      format: normalizedFormat,
      code: req.body.code,
      totalMs: duration,
      renderMs,
      queueMs,
      postProcessMs,
      result,
      warnings,
      errorField,
      errorConstraint
    })
  }
})

app.get('/healthz', (req: Request, res: Response) => {
  const requestId = generateRequestId()
  const start = Date.now()

  logRequest(requestId, req.method, req.path)
  res
    .status(200)
    .set('Content-Type', 'text/plain')
    .set('X-Request-Id', requestId)
    .send('ok')
  const duration = Date.now() - start
  logResponse(requestId, 200, duration, 'success', null)
})

/**
 * Turns body-parser's "too large" error into the usual JSON error response.
 * Other body errors (such as malformed JSON) keep Express's default handling.
 */
app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
  if (!isPayloadTooLarge(error)) {
    next(error)
    return
  }
  const requestId = generateRequestId()
  res
    .status(413)
    .set('Content-Type', 'application/json')
    .set('X-Request-Id', requestId)
    .json(
      buildErrorResponse({
        requestId,
        errorType: 'payload_too_large',
        statusCode: 413,
        stderr: '',
        exitCode: null,
        format: DEFAULT_FORMAT,
        errorMessage:
          `Request body exceeds the limit of ${BODY_LIMIT_BYTES} bytes. ` +
          'Make embedded icons smaller (2x size or less, fewer colors), ' +
          'or split the diagram into several requests.',
        errorField: null,
        errorConstraint: 'max_body_bytes'
      })
    )
})

function isPayloadTooLarge(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { type?: unknown }).type === 'entity.too.large'
  )
}

async function closeRenderer(options: RendererCloseOptions = {}): Promise<void> {
  await renderer.close(options)
}

async function readyRenderer(): Promise<void> {
  await Promise.all([renderer.ready(), loadInstalledFontFamilies()])
}

export { app, closeRenderer, readyRenderer }

/**
 * Steps before drawing, the same in both renderer modes:
 * remove the front matter title (hide_title) and check requested fonts.
 */
function prepareCode(
  code: string,
  validation: ReturnType<typeof validateRenderRequest>,
  warnings: WarningCollector
): string {
  let prepared = code
  if (validation.hideTitle) {
    const removed = removeFrontmatterTitle(code)
    if (removed.result === 'removed') {
      prepared = removed.code
    } else if (removed.result === 'not_found') {
      warnings.add(WarningCode.HideTitleNoEffect, {})
    } else {
      warnings.add(WarningCode.HideTitleUnsupportedFormat, {})
    }
  }

  const declared = collectDeclaredFontFamilies({
    mermaidConfig: validation.mermaidConfig,
    code: prepared
  })
  for (const missing of findMissingFontFamilies(declared)) {
    warnings.add(WarningCode.FontNotInstalled, {
      family: missing.family,
      field: missing.field
    })
  }
  return prepared
}

function buildSizeHeaders(result: {
  diagramWidth?: number
  diagramHeight?: number
  imageWidth?: number
  imageHeight?: number
  imageScale?: number
}): Record<string, string> {
  const headers: Record<string, string> = {}
  const round = (value: number, digits: number) => {
    const factor = 10 ** digits
    return String(Math.round(value * factor) / factor)
  }
  if (result.diagramWidth !== undefined && result.diagramHeight !== undefined) {
    headers['X-Diagram-Width'] = round(result.diagramWidth, 1)
    headers['X-Diagram-Height'] = round(result.diagramHeight, 1)
  }
  if (result.imageWidth !== undefined && result.imageHeight !== undefined) {
    headers['X-Image-Width'] = String(result.imageWidth)
    headers['X-Image-Height'] = String(result.imageHeight)
  }
  if (result.imageScale !== undefined) {
    headers['X-Image-Scale'] = round(result.imageScale, 3)
  }
  return headers
}

function addSvgOnlyPostProcessWarningForPng(
  format: string,
  validation: ReturnType<typeof validateRenderRequest>,
  warnings: WarningCollector
): void {
  if (!validation.valid || format !== 'png') return
  if (!validation.postProcess.strip_max_width) return

  warnings.add(WarningCode.SvgOnlyOptionInPng, {
    option: 'post_process.strip_max_width',
    requested_format: format,
    applies_to_format: DEFAULT_FORMAT
  })
}

function observeRenderRequest(input: {
  requestId: string
  format: string
  code: unknown
  totalMs: number
  renderMs: number
  queueMs: number
  postProcessMs: number
  result: RenderLogResult
  warnings: WarningCollector
  errorField: string | null
  errorConstraint: string | null
}): void {
  const stats = renderer.getPoolStats?.() ?? {
    inUse: 0,
    queued: 0,
    browserRestartsTotal: 0,
    renderTimeoutsTotal: 0
  }
  observability.syncPoolStats(stats)
  observability.observeRequest({
    requestId: input.requestId,
    format: input.format,
    codeBytes:
      typeof input.code === 'string'
        ? Buffer.byteLength(input.code, 'utf8')
        : 0,
    queueMs: input.queueMs,
    renderMs: input.renderMs,
    postProcessMs: input.postProcessMs,
    totalMs: input.totalMs,
    poolInUse: stats.inUse,
    poolWaiting: stats.queued,
    result: input.result,
    warnings: input.warnings.drain().map((warning) => warning.code),
    errorField: input.errorField,
    errorConstraint: input.errorConstraint
  })
}
