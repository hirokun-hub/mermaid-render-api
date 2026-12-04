import { promises as fs } from 'node:fs'
import { join } from 'node:path'

import {
  DEFAULT_PNG_SCALE,
  TEMP_DIR,
  type MermaidConfig
} from '../config.js'
import { extractMermaidError } from '../utils/extractMermaidError.js'
import { WarningCode, type Warning } from '../utils/warnings.js'
import { readPngSize, readSvgViewBoxSize, type Size } from './imageSize.js'
import { MermaidRenderer } from './mermaidRenderer.js'
import type {
  MermaidRendererAdapter,
  RendererCloseOptions,
  RenderInput,
  RenderResult,
  RendererPoolStats
} from './mermaidRendererAdapter.js'
import { applyPostProcess, rewriteRootSvgId } from './postProcess.js'

export class CliFallbackAdapter implements MermaidRendererAdapter {
  private readonly renderer = new MermaidRenderer()

  async ready(): Promise<void> {
    await Promise.resolve()
  }

  async render(input: RenderInput): Promise<RenderResult> {
    // One deadline for the whole request: PNG needs a second (SVG) render to
    // know the diagram size, and both together must fit in timeout_ms.
    const deadline = Date.now() + input.timeoutMs
    const { mermaidConfig, warnings } = stripHttpOnlyOptions(input)
    const cliInput: RenderInput = { ...input, mermaidConfig }

    const configPaths = await writeCliConfigFiles(cliInput)
    try {
      const main = await this.renderOnce(cliInput, input.format, configPaths, deadline)
      if (!main.success) return main.failure

      let diagram: Size | null = null
      let image: Size | null = null
      if (input.format === 'svg') {
        diagram = readSvgViewBoxSize(main.data.toString('utf8'))
      } else {
        image = readPngSize(main.data)
        const measured = await this.renderOnce(cliInput, 'svg', configPaths, deadline)
        if (!measured.success) return measured.failure
        diagram = readSvgViewBoxSize(measured.data.toString('utf8'))
      }

      const postProcessed = applyPostProcess({
        requestId: input.requestId,
        data: maybeRewriteSvgId(main.data, input),
        format: input.format,
        postProcess: input.postProcess
      })

      return {
        success: true,
        data: postProcessed.data,
        queueMs: 0,
        postProcessMs: postProcessed.durationMs,
        exitCode: 0,
        diagramWidth: diagram?.width,
        diagramHeight: diagram?.height,
        imageWidth: image?.width,
        imageHeight: image?.height,
        imageScale: input.format === 'png' ? input.scale ?? DEFAULT_PNG_SCALE : undefined,
        warnings
      }
    } finally {
      await cleanupCliConfigFiles(configPaths)
    }
  }

  private async renderOnce(
    input: RenderInput,
    format: RenderInput['format'],
    configPaths: CliConfigPaths,
    deadline: number
  ): Promise<{ success: true; data: Buffer } | { success: false; failure: RenderResult }> {
    const remainingMs = deadline - Date.now()
    if (remainingMs <= 0) {
      return {
        success: false,
        failure: {
          success: false,
          errorType: 'timeout',
          queueMs: 0,
          errorMessage: 'render timed out',
          rawErrorText: 'render timed out',
          exitCode: null,
          line: null
        }
      }
    }

    const result = await this.renderer.render(
      // A distinct id per render keeps the temporary files apart.
      format === input.format ? input.requestId : `${input.requestId}-measure`,
      input.code,
      format,
      remainingMs,
      { ...configPaths, scale: input.scale }
    )

    if (!result.success) {
      const rawErrorText = result.stderr ?? ''
      const extracted = extractMermaidError(rawErrorText)
      return {
        success: false,
        failure: {
          success: false,
          rawErrorText,
          queueMs: 0,
          exitCode: result.exitCode,
          errorType: result.errorType ?? extracted.errorType,
          errorMessage: extracted.errorMessage,
          line: extracted.line
        }
      }
    }

    return { success: true, data: result.data ?? Buffer.alloc(0) }
  }

  async close(options: RendererCloseOptions = {}): Promise<void> {
    void options
    await Promise.resolve()
  }

  async healthCheck(): Promise<boolean> {
    return true
  }

  isPoolReady(): boolean {
    return true
  }

  getPoolStats(): RendererPoolStats {
    return {
      inUse: 0,
      queued: 0,
      browserRestartsTotal: 0,
      renderTimeoutsTotal: 0
    }
  }
}

/**
 * CLI mode keeps its current drawing: options received over HTTP that it does
 * not support are removed before the config file is written, with a warning.
 * (ELK settings written in the diagram itself still work as before.)
 */
function stripHttpOnlyOptions(input: RenderInput): {
  mermaidConfig: MermaidConfig
  warnings: Warning[]
} {
  const warnings: Warning[] = []
  const mermaidConfig: MermaidConfig = { ...input.mermaidConfig }
  for (const key of ['layout', 'elk'] as const) {
    if (mermaidConfig[key] !== undefined) {
      delete mermaidConfig[key]
      warnings.push({
        code: WarningCode.OptionIgnoredInCliMode,
        detail: { field: `mermaid_config.${key}` }
      })
    }
  }
  if (input.backgroundColor !== undefined) {
    warnings.push({
      code: WarningCode.OptionIgnoredInCliMode,
      detail: { field: 'background_color' }
    })
  }
  return { mermaidConfig, warnings }
}

interface CliConfigPaths {
  mermaidConfigPath: string
  puppeteerConfigPath: string
}

async function writeCliConfigFiles(input: RenderInput): Promise<CliConfigPaths> {
  await fs.mkdir(TEMP_DIR, { recursive: true })
  const mermaidConfigPath = join(TEMP_DIR, `${input.requestId}.mermaid.json`)
  const puppeteerConfigPath = join(TEMP_DIR, `${input.requestId}.puppeteer.json`)

  await fs.writeFile(
    mermaidConfigPath,
    JSON.stringify(input.mermaidConfig, null, 2),
    'utf8'
  )

  await fs.writeFile(
    puppeteerConfigPath,
    JSON.stringify(
      {
        headless: 'shell',
        args: [
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-extensions',
          '--disable-background-timer-throttling',
          '--disable-renderer-backgrounding',
          '--font-render-hinting=none'
        ],
        protocolTimeout: 30000
      },
      null,
      2
    ),
    'utf8'
  )

  return { mermaidConfigPath, puppeteerConfigPath }
}

async function cleanupCliConfigFiles(paths: CliConfigPaths): Promise<void> {
  await Promise.all([
    fs.rm(paths.mermaidConfigPath, { force: true }).catch(() => undefined),
    fs.rm(paths.puppeteerConfigPath, { force: true }).catch(() => undefined)
  ])
}

function maybeRewriteSvgId(data: Buffer, input: RenderInput): Buffer {
  if (input.format !== 'svg' || input.postProcess?.rewrite_ids === false) {
    return data
  }

  return Buffer.from(
    rewriteRootSvgId(data.toString('utf8'), `mermaid-${input.requestId}`),
    'utf8'
  )
}
