/**
 * Sends one shot to its server, saves the image, and runs the automatic checks
 * (status, warnings, PNG size = diagram size x scale, pixel limit, corners).
 */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { ImageInspector, readPngSize, readSvgViewBox } from '../../test/helpers/imageInspect.js'
import type { ServerKey, Shot } from './cases.js'

export interface WarningEntry {
  code: string
  field?: string
  value?: string
  message?: string
  hint?: string
}

export interface AutoCheck {
  label: string
  ok: boolean
}

export interface ShotResult {
  shot: Shot
  status: number
  headers: Record<string, string>
  warnings: WarningEntry[]
  /** File name (inside the image folder) of the picture shown on the slide. */
  displayImage?: string
  /** Short text of the error body when the status is not 200. */
  errorSummary?: string
  errorBody?: Record<string, unknown>
  sizeText: string
  autoChecks: AutoCheck[]
  /** Raw image (for comparisons). */
  image?: Buffer
  format: string
}

const PNG_WIDTH_TOLERANCE_PX = 4
/** Pictures on slides never need more than this width (a slide is 960 px). */
const DISPLAY_MAX_WIDTH = 1800
/** SVGs are shown as the browser draws them (<img>), at 2x for sharp slides. */
const SVG_DISPLAY_SCALE = 2
/** Text must keep at least this much room to the shape's outer box (the samples measured 4 px or more). */
const MIN_LABEL_PADDING_PX = 3
/** "In the middle" = left/right (and top/bottom) room differ by no more than this. */
const CENTER_TOLERANCE_PX = 2

export class ShotRunner {
  private counter = 0

  constructor(
    private readonly servers: Partial<Record<ServerKey, string>>,
    private readonly inspector: ImageInspector,
    private readonly imageDir: string,
    private readonly maxPngPixels: number
  ) {}

  hasServer(key: ServerKey): boolean {
    return Boolean(this.servers[key])
  }

  /** Sends `concurrent` copies at once and keeps the response whose status was expected (or the first). */
  async run(shot: Shot, concurrent = 1): Promise<ShotResult> {
    const responses = await Promise.all(Array.from({ length: concurrent }, () => this.send(shot)))
    const chosen = responses.find((r) => r.status === shot.expectStatus) ?? responses[0]
    return this.toResult(shot, chosen)
  }

  private async send(shot: Shot): Promise<{ status: number; headers: Headers; body: Buffer }> {
    const base = this.servers[shot.server ?? 'main']
    if (!base) throw new Error(`server "${shot.server}" is not configured`)
    const res = await fetch(`${base}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: shot.rawBody ?? JSON.stringify(shot.body)
    })
    return { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) }
  }

  private async toResult(
    shot: Shot,
    res: { status: number; headers: Headers; body: Buffer }
  ): Promise<ShotResult> {
    const headers = Object.fromEntries(res.headers.entries())
    const warnings = parseWarnings(headers['x-render-warnings'])
    const format = String(shot.body.format ?? (shot.rawBody ? 'png' : 'svg'))
    const result: ShotResult = {
      shot,
      status: res.status,
      headers,
      warnings,
      sizeText: '',
      autoChecks: [],
      format
    }
    const expectStatus = shot.expectStatus ?? 200
    result.autoChecks.push({ label: `返事の番号が ${expectStatus}（実際 ${res.status}）`, ok: res.status === expectStatus })
    result.autoChecks.push(...warningChecks(shot, warnings))

    if (res.status !== 200) {
      result.errorBody = safeJson(res.body)
      result.errorSummary = summarizeError(result.errorBody, res.body)
      return result
    }
    result.image = res.body
    if (format === 'png') await this.addPng(result, res.body)
    else await this.addSvg(result, res.body.toString('utf8'))
    // The previous version has no size headers: only its picture is used.
    if (shot.server === 'baseline') result.autoChecks = result.autoChecks.filter((c) => !c.label.startsWith('X-'))
    if (shot.expectCorners) await this.addCornerCheck(result, shot.expectCorners)
    return result
  }

  private async addPng(result: ShotResult, png: Buffer): Promise<void> {
    const size = readPngSize(png)
    const diagramWidth = Number(result.headers['x-diagram-width'])
    const diagramHeight = Number(result.headers['x-diagram-height'])
    const scale = Number(result.headers['x-image-scale'] ?? 1)
    // Kept short so it fits under a small picture; the pixel count matters only for big images.
    const megaPixels = (size.width * size.height) / 1e6
    const pixels = `${size.width}×${size.height}${megaPixels >= 5 ? `・${megaPixels.toFixed(1)}M画素` : ''}`
    result.sizeText = Number.isFinite(diagramWidth)
      ? `図 ${diagramWidth}×${diagramHeight} → ${pixels}・${scale}倍`
      : `PNG ${pixels}`
    result.autoChecks.push({ label: 'X-Diagram-Width/Height（図の大きさ）が付いている', ok: Number.isFinite(diagramWidth) })
    // CLI mode keeps the old drawing (an 800 px frame), so wide diagrams shrink there by design.
    if (Number.isFinite(diagramWidth) && result.shot.server !== 'cli') {
      const expectedWidth = diagramWidth * scale
      result.autoChecks.push({
        label: `PNG の幅 ${size.width} ≒ 図の幅×倍率 ${expectedWidth.toFixed(0)}（±${PNG_WIDTH_TOLERANCE_PX}）`,
        ok: Math.abs(size.width - expectedWidth) <= PNG_WIDTH_TOLERANCE_PX
      })
    }
    result.autoChecks.push(
      {
        label: 'X-Image-Width/Height が実際の PNG と同じ',
        ok:
          Number(result.headers['x-image-width']) === size.width &&
          Number(result.headers['x-image-height']) === size.height
      },
      { label: `画素数が上限 ${this.maxPngPixels / 1e6}M 以内`, ok: size.width * size.height <= this.maxPngPixels }
    )
    const display = size.width > DISPLAY_MAX_WIDTH ? await this.inspector.shrinkPng(png, DISPLAY_MAX_WIDTH) : png
    result.displayImage = await this.save(display, 'png')
    if (result.shot.cropCss) {
      await this.addCrop(result, png, scale)
      result.sizeText = `${size.width}×${size.height} の一部・${scale}倍`
    }
  }

  private async addCrop(result: ShotResult, png: Buffer, scale: number): Promise<void> {
    const crop = result.shot.cropCss
    if (!crop) return
    const size = readPngSize(png)
    const x = Math.round(crop.x * scale)
    const y = Math.round(crop.y * scale)
    const w = Math.min(Math.round(crop.width * scale), size.width - x)
    const h = Math.min(Math.round(crop.height * scale), size.height - y)
    result.displayImage = await this.save(await this.inspector.cropPng(png, x, y, w, h), 'png')
  }

  private async addSvg(result: ShotResult, svg: string): Promise<void> {
    let viewBox
    try {
      viewBox = readSvgViewBox(svg)
    } catch {
      result.autoChecks.push({ label: 'SVG に viewBox がある（図の大きさが分かる）', ok: false })
      // Shown anyway, in a frame as wide as the SVG's max-width.
      const maxWidth = Number(/max-width:\s*([\d.]+)px/.exec(svg)?.[1] ?? 400)
      viewBox = { width: maxWidth, height: Math.round(maxWidth / 4) }
      result.sizeText = 'SVG（viewBox なし）'
    }
    result.sizeText ||= `SVG 図 ${round1(viewBox.width)}×${round1(viewBox.height)}`
    if (result.sizeText.startsWith('SVG 図')) {
      result.autoChecks.push({
        label: 'X-Diagram-Width が SVG の viewBox と同じ',
        ok: Math.abs(Number(result.headers['x-diagram-width']) - viewBox.width) <= 0.1
      })
    }
    await this.save(Buffer.from(svg, 'utf8'), 'svg')
    if (result.shot.server !== 'baseline') await this.addLabelFit(result, svg, viewBox.width)
    const raster = await this.inspector.rasterizeSvg(svg, viewBox, SVG_DISPLAY_SCALE)
    const display = readPngSize(raster).width > DISPLAY_MAX_WIDTH ? await this.inspector.shrinkPng(raster, DISPLAY_MAX_WIDTH) : raster
    result.displayImage = await this.save(display, 'png')
  }

  /** Checks that the text of every node stays inside its shape with some room (and in the middle when asked). */
  private async addLabelFit(result: ShotResult, svg: string, width: number): Promise<void> {
    const fits = await this.inspector.measureLabelFit(svg, width)
    if (fits.length === 0) return
    const minSide = Math.min(...fits.map((f) => Math.min(f.left, f.right)))
    const minEnd = Math.min(...fits.map((f) => Math.min(f.top, f.bottom)))
    const sticking = fits.filter((f) => Math.min(f.left, f.right, f.top, f.bottom) < -0.5)
    const tight = fits.filter((f) => Math.min(f.left, f.right, f.top, f.bottom) < MIN_LABEL_PADDING_PX)
    result.sizeText += `・余白 最小 左右${round1(minSide)}／上下${round1(minEnd)}px`
    result.autoChecks.push(
      {
        label: `文字が形からはみ出していない（${fits.length}個${sticking.length ? `・はみ出し：${sticking.map((f) => f.text).join('、')}` : ''}）`,
        ok: sticking.length === 0
      },
      {
        label: `文字と枠の間に ${MIN_LABEL_PADDING_PX}px 以上の余白${tight.length ? `（足りない：${tight.map((f) => f.text).join('、')}）` : ''}`,
        ok: tight.length === 0
      }
    )
    if (!result.shot.checkCentered) return
    const offCenter = fits.filter(
      (f) => Math.abs(f.left - f.right) > CENTER_TOLERANCE_PX || Math.abs(f.top - f.bottom) > CENTER_TOLERANCE_PX
    )
    result.autoChecks.push({
      label: `文字が真ん中（左右・上下の差 ${CENTER_TOLERANCE_PX}px 以内）${offCenter.length ? `（ずれ：${offCenter.map((f) => `${f.text} 左${round1(f.left)}右${round1(f.right)}上${round1(f.top)}下${round1(f.bottom)}`).join('、')}）` : ''}`,
      ok: offCenter.length === 0
    })
  }

  private async addCornerCheck(result: ShotResult, expected: string): Promise<void> {
    const png =
      result.format === 'png'
        ? (result.image as Buffer)
        : await this.inspector.rasterizeSvg((result.image as Buffer).toString('utf8'))
    const corners = await this.inspector.cornerPixels(png)
    const ok = corners.every((c) => cornerMatches(c, expected))
    const label = expected === 'transparent' ? '四隅が透明' : `四隅が ${expected}`
    result.autoChecks.push({ label, ok })
  }

  /** Saves a buffer under a numbered name and returns the file name. */
  async save(data: Buffer, ext: string): Promise<string> {
    this.counter += 1
    const name = `${String(this.counter).padStart(4, '0')}.${ext}`
    await writeFile(join(this.imageDir, name), data)
    return name
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10

function cornerMatches(c: { r: number; g: number; b: number; a: number }, expected: string): boolean {
  if (expected === 'transparent') return c.a === 0
  const r = parseInt(expected.slice(1, 3), 16)
  const g = parseInt(expected.slice(3, 5), 16)
  const b = parseInt(expected.slice(5, 7), 16)
  return c.a === 255 && Math.abs(c.r - r) <= 2 && Math.abs(c.g - g) <= 2 && Math.abs(c.b - b) <= 2
}

function warningChecks(shot: Shot, warnings: WarningEntry[]): AutoCheck[] {
  const codes = warnings.map((w) => w.code)
  const checks: AutoCheck[] = (shot.expectWarnings ?? []).map((code) => ({
    label: `警告 ${code} が出ている`,
    ok: codes.includes(code)
  }))
  if (shot.expectNoWarnings) checks.push({ label: '警告が出ていない', ok: codes.length === 0 })
  return checks
}

export function parseWarnings(header: string | undefined): WarningEntry[] {
  if (!header) return []
  try {
    const parsed = JSON.parse(header) as unknown
    return Array.isArray(parsed) ? (parsed as WarningEntry[]) : []
  } catch {
    return [{ code: '(X-Render-Warnings が JSON ではない)' }]
  }
}

function safeJson(body: Buffer): Record<string, unknown> | undefined {
  try {
    return JSON.parse(body.toString('utf8')) as Record<string, unknown>
  } catch {
    return undefined
  }
}

function summarizeError(json: Record<string, unknown> | undefined, body: Buffer): string {
  if (!json) return body.toString('utf8').slice(0, 60)
  const parts = [json.error_type, json.error_field, json.error_constraint, json.line ? `${json.line}行目` : null]
  const message = String(json.error_message ?? json.message ?? json.stderr ?? '').split('\n')[0].slice(0, 48)
  return [...parts.filter(Boolean).map(String), message].filter(Boolean).join(' / ')
}
