/**
 * Styling probes: for one diagram type, try each way of changing the look and
 * see whether the picture changes. Shared by scripts/styling-support.ts (writes
 * the table GET /capabilities publishes) and the A9 e2e test (measures again).
 *
 * Every probe is judged on the PNG the server returns (the picture a user gets).
 * Two ways of judging, chosen so that a failed attempt cannot look like a success:
 *   marker: the probe paints with magenta, which no sample uses. Works when
 *           magenta pixels appear. (HTML shown as plain text has no magenta.)
 *   change: the diagram size or its pixels change by more than the noise
 *           between two identical requests.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  cornerRadiusThemeCss,
  lineWidthThemeCss,
  STYLING_TOOL_KEYS,
  type StylingOutcome,
  type StylingSupportEntry,
  type StylingTool
} from '../../src/server/stylingShared.js'
import type { ImageInspector } from './imageInspect.js'

/** The two checks a probe needs from the image inspector (a test can pass a stand-in). */
export type ProbeInspector = Pick<ImageInspector, 'diffPngs' | 'countPixelsNear'>

const TYPES_DIR = join(process.cwd(), 'test/fixtures/render-catalog/types')
const PROBES_FILE = join(process.cwd(), 'test/fixtures/styling-probes/probes.json')

const MARKER = { r: 255, g: 0, b: 255 }
const MARKER_HEX = '#FF00FF'
const MARKER_MIN_PIXELS = 20
/** Drawn at 2x so thin lines and small text keep solid pixels. */
const PROBE_SCALE = 2
const CHANGE_MIN_RATIO = 0.0005
const SIZE_CHANGE_MIN_PX = 0.5
/** Exaggerated numbers: the question is where the selectors match, not how it looks. */
const CORNER_RADIUS_PROBE_CSS = cornerRadiusThemeCss('16')
const LINE_WIDTH_PROBE_CSS = lineWidthThemeCss('4')
/**
 * Any themeCSS replaces the server's default themeCSS, which alone moves a few
 * pixels (the rim of edge label backgrounds). The recipe probes are compared
 * with this no-op themeCSS so that only their own selectors are measured.
 */
const NO_OP_THEME_CSS = '.styling-probe-none { fill: red; }'

const THEME_VARIABLES_PROBE = {
  theme: 'base',
  themeVariables: {
    primaryColor: '#FFD6F5',
    primaryTextColor: '#8A0066',
    primaryBorderColor: '#D100A3',
    lineColor: '#D100A3',
    secondaryColor: '#FFE9B8',
    tertiaryColor: '#D8F0FF',
    textColor: '#8A0066'
  }
}

const THEME_CSS_PROBE =
  `rect, path, circle, ellipse, polygon, line, polyline { stroke: ${MARKER_HEX} !important; } ` +
  `text, tspan { fill: ${MARKER_HEX} !important; } span, p, div { color: ${MARKER_HEX} !important; }`

interface CodeEdit {
  find?: string
  replace?: string
  append?: string[]
  tried?: string
}

interface TypeProbes {
  style: CodeEdit
  html: CodeEdit
  config: Record<string, Record<string, unknown>> | null
}

export interface RenderReply {
  status: number
  body: Buffer
  /** X-Diagram-Width / X-Diagram-Height (CSS px); null when the request failed. */
  diagramWidth: number | null
  diagramHeight: number | null
}

export type PostRender = (body: Record<string, unknown>) => Promise<RenderReply>

export interface TypeMeasurement {
  keyword: string
  entry: StylingSupportEntry
  /** Numbers behind each result, for the measurement record. */
  detail: Record<string, string>
}

const PROBE_FILE = JSON.parse(readFileSync(PROBES_FILE, 'utf8')) as {
  types: Record<string, TypeProbes>
  aliases: Record<string, string[]>
}
const PROBES = PROBE_FILE.types

export function listProbeTypeIds(): string[] {
  return Object.keys(PROBES)
}

/** Other first-line keywords that draw the same diagram type, such as `graph` for a flowchart. */
export function listAliasKeywords(typeId: string): string[] {
  return PROBE_FILE.aliases[typeId] ?? []
}

function readSampleCode(typeId: string): string {
  return readFileSync(join(TYPES_DIR, `${typeId}.mmd`), 'utf8')
}

/** The word an author writes first, such as `flowchart` or `sequenceDiagram`. */
export function readKeyword(typeId: string): string {
  const firstLine = readSampleCode(typeId).split('\n').find((line) => line.trim() !== '') ?? ''
  return firstLine.trim().split(/\s+/)[0]
}

/** The sample of the type, written with `keyword` as its first word when one is given. */
function readTypeCode(typeId: string, keyword?: string): string {
  const code = readSampleCode(typeId)
  if (keyword === undefined) return code
  // The samples start with the keyword, so the first occurrence is the first-line keyword.
  return code.replace(readKeyword(typeId), keyword)
}

/** True when two rows say the same about every tool and both halves of the recipe. */
export function sameOutcomes(a: StylingSupportEntry, b: StylingSupportEntry): boolean {
  return JSON.stringify([a.tools, a.recipe]) === JSON.stringify([b.tools, b.recipe])
}

function markerHtml(text: string): string {
  // One declaration only: a `;` ends the statement in several diagram grammars.
  return `<span style='background:magenta'>${text}</span>`
}

function applyEdit(code: string, edit: CodeEdit): string {
  let edited = code
  if (edit.find !== undefined && edit.replace !== undefined) {
    if (!edited.includes(edit.find)) throw new Error(`probe text not found in the sample: ${edit.find}`)
    edited = edited.replace(edit.find, edit.replace)
  }
  if (edit.append) edited = `${edited.trimEnd()}\n${edit.append.join('\n')}\n`
  return edited.replace(/\{HTML:([^}]*)\}/g, (_match, text: string) => markerHtml(text))
}

function describeConfigKeys(config: Record<string, Record<string, unknown>>): string {
  return Object.entries(config)
    .flatMap(([section, keys]) => Object.keys(keys).map((key) => `${section}.${key}`))
    .join(', ')
}

/** JSON is valid YAML, so the config goes into the front matter as one line. */
function withFrontMatterConfig(code: string, config: Record<string, unknown>): string {
  return `---\nconfig: ${JSON.stringify(config)}\n---\n${code}`
}

interface Baseline {
  reply: RenderReply
  noise: number
  markerPixels: number
}

interface Failure {
  status: number
  errorType: string
  /** The reason the server names: error_message, or the first line of stderr. */
  message: string
  /** True when the failure is known to be Mermaid's answer about the diagram (see raisedByMermaid). */
  byMermaid: boolean
}

/** Puppeteer's words when the page holds no SVG after Mermaid ran: Mermaid drew nothing. */
const NO_SVG_REASON = 'failed to find element matching selector "svg"'
/**
 * A stack frame inside the Mermaid bundle, such as
 *   MindmapDB.addNode (https://host/app/node_modules/mermaid/dist/chunks/x.mjs:845:15)
 * It shows that Mermaid's own code threw the error in the page. The file name
 * alone is not enough: a failure to load the bundle names the same path in its reason.
 */
const MERMAID_STACK_FRAME = /^\s*(?:at\s+)?\S[^()]*\(https?:\/\/\S*\/node_modules\/mermaid\/dist\/\S+:\d+:\d+\)\s*$/

/** True when a line after the reason (the first line) is a stack frame inside the Mermaid bundle. */
function hasMermaidStackFrame(stderr: string): boolean {
  return stderr.split('\n').slice(1).some((line) => MERMAID_STACK_FRAME.test(line))
}

/**
 * The server answers 500 render_error for three different things: Mermaid could
 * not draw the diagram, the drawing machinery failed (a lost browser connection
 * comes with a reason too), and its own unexpected errors (no reason at all).
 * Only the first is a fact about the diagram type, so it is recognised by what
 * it looks like, not by excluding the others: an unknown failure stops the run.
 */
function raisedByMermaid(errorType: string, message: string, stderr: string): boolean {
  if (errorType === 'parse_error') return true
  if (errorType !== 'render_error') return false
  return message === NO_SVG_REASON || hasMermaidStackFrame(stderr)
}

function readFailure(reply: RenderReply): Failure {
  try {
    const body = JSON.parse(reply.body.toString('utf8')) as {
      error_type?: unknown
      error_message?: unknown
      stderr?: unknown
    }
    const errorType = String(body.error_type ?? '')
    const stderr = String(body.stderr ?? '')
    // Mermaid's own errors can arrive in stderr only; the lines after the first are a stack trace.
    const message = String(body.error_message ?? '') || stderr.split('\n')[0]
    return { status: reply.status, errorType, message, byMermaid: raisedByMermaid(errorType, message, stderr) }
  } catch {
    return { status: reply.status, errorType: '', message: '', byMermaid: false }
  }
}

function describeFailure(failure: Failure): string {
  return `status ${failure.status}, error_type ${failure.errorType || 'none'}, message ${failure.message || 'none'}`
}

/**
 * Draws one probe. Returns the picture, or null when the diagram cannot be drawn
 * with the probe ("rejected"). Every other failure stops the measurement, so that
 * a busy or broken server never reaches the published table (429, 503, 504, a
 * lost browser connection, the server's own unexpected errors, ...).
 * A failure counts as "rejected" only with proof that the probe causes it:
 * it is Mermaid's answer about the diagram, a second try gives the same answer
 * (again recognised as Mermaid's), and the same sample without the probe is
 * still drawn right after.
 */
async function drawProbe(
  probe: string,
  request: Record<string, unknown>,
  sampleRequest: Record<string, unknown>,
  post: PostRender
): Promise<RenderReply | null> {
  const reply = await post(request)
  if (reply.status === 200) return reply
  const failure = readFailure(reply)
  if (!failure.byMermaid) {
    throw new Error(`${probe}: the probe was not answered (${describeFailure(failure)}); measure again`)
  }
  // The second answer must pass the same test, not only repeat the words of the first.
  const again = readFailure(await post(request))
  if (!again.byMermaid || describeFailure(again) !== describeFailure(failure)) {
    throw new Error(
      `${probe}: failed differently on a second try (${describeFailure(failure)} / ${describeFailure(again)}); measure again`
    )
  }
  const sample = await post(sampleRequest)
  if (sample.status !== 200) {
    throw new Error(`${probe}: after the failure the sample itself was not drawn (status ${sample.status}); measure again`)
  }
  return null
}

async function drawBaseline(
  sampleRequest: Record<string, unknown>,
  post: PostRender,
  inspector: ProbeInspector
): Promise<Baseline> {
  const first = await post(sampleRequest)
  const second = await post(sampleRequest)
  if (first.status !== 200 || second.status !== 200) {
    throw new Error(`the sample itself was not drawn (status ${first.status} / ${second.status})`)
  }
  return {
    reply: first,
    noise: (await inspector.diffPngs(first.body, second.body)).ratio,
    markerPixels: await inspector.countPixelsNear(first.body, MARKER)
  }
}

const REJECTED: [StylingOutcome, string] = ['rejected', 'not drawn, the same way twice']

async function judgeByMarker(
  reply: RenderReply | null,
  base: Baseline,
  inspector: ProbeInspector
): Promise<[StylingOutcome, string]> {
  if (reply === null) return REJECTED
  const added = (await inspector.countPixelsNear(reply.body, MARKER)) - base.markerPixels
  return [added >= MARKER_MIN_PIXELS ? 'works' : 'no_effect', `marker pixels +${added}`]
}

function sizeOf(reply: RenderReply): string {
  return `${reply.diagramWidth}x${reply.diagramHeight}`
}

async function judgeByChange(
  reply: RenderReply | null,
  base: Baseline,
  inspector: ProbeInspector
): Promise<[StylingOutcome, string]> {
  if (reply === null) return REJECTED
  const sizeChanged =
    Math.abs((reply.diagramWidth ?? 0) - (base.reply.diagramWidth ?? 0)) > SIZE_CHANGE_MIN_PX ||
    Math.abs((reply.diagramHeight ?? 0) - (base.reply.diagramHeight ?? 0)) > SIZE_CHANGE_MIN_PX
  if (sizeChanged) return ['works', `size ${sizeOf(base.reply)} -> ${sizeOf(reply)}`]
  const ratio = (await inspector.diffPngs(base.reply.body, reply.body)).ratio
  // Twice the noise: a diagram that is drawn differently every time must not count as changed.
  const changed = ratio > base.noise * 2 + CHANGE_MIN_RATIO
  return [changed ? 'works' : 'no_effect', `pixels ${(ratio * 100).toFixed(3)}% (noise ${(base.noise * 100).toFixed(3)}%)`]
}

/** Measures one type; with `aliasKeyword`, the same sample and probes written with that first-line keyword. */
export async function measureType(
  typeId: string,
  post: PostRender,
  inspector: ProbeInspector,
  aliasKeyword?: string
): Promise<TypeMeasurement> {
  const probes = PROBES[typeId]
  if (!probes) throw new Error(`no styling probes for ${typeId}`)
  const code = readTypeCode(typeId, aliasKeyword)
  const probeName = aliasKeyword ?? typeId
  const sampleRequest = { code, format: 'png', scale: PROBE_SCALE }
  const base = await drawBaseline(sampleRequest, post, inspector)
  const draw = (probe: string, extra: Record<string, unknown>, source = code) =>
    drawProbe(`${probeName} ${probe}`, { ...sampleRequest, code: source, ...extra }, sampleRequest, post)
  const drawThemeCss = (probe: string, themeCSS: string) => draw(probe, { mermaid_config: { themeCSS } })

  const noOpReply = await drawThemeCss('no-op themeCSS', NO_OP_THEME_CSS)
  if (noOpReply === null) throw new Error(`${probeName}: the sample was not drawn with a themeCSS that matches nothing`)
  const cssBase = { ...base, reply: noOpReply }

  const judged: Record<StylingTool | 'corner_radius' | 'line_width', [StylingOutcome, string]> = {
    theme_variables: await judgeByChange(
      await draw('theme_variables', { mermaid_config: THEME_VARIABLES_PROBE }),
      base,
      inspector
    ),
    theme_css: await judgeByMarker(await drawThemeCss('theme_css', THEME_CSS_PROBE), base, inspector),
    class_def_style: await judgeByMarker(
      await draw('class_def_style', {}, applyEdit(code, probes.style)),
      base,
      inspector
    ),
    html_label: await judgeByMarker(await draw('html_label', {}, applyEdit(code, probes.html)), base, inspector),
    diagram_config: probes.config
      ? await judgeByChange(
          await draw('diagram_config', {}, withFrontMatterConfig(code, probes.config)),
          base,
          inspector
        )
      : ['not_available', 'no config section'],
    corner_radius: await judgeByChange(
      await drawThemeCss('corner_radius', CORNER_RADIUS_PROBE_CSS),
      cssBase,
      inspector
    ),
    line_width: await judgeByChange(await drawThemeCss('line_width', LINE_WIDTH_PROBE_CSS), cssBase, inspector)
  }

  return {
    keyword: aliasKeyword ?? readKeyword(typeId),
    entry: {
      tools: Object.fromEntries(STYLING_TOOL_KEYS.map((tool) => [tool, judged[tool][0]])) as Record<
        StylingTool,
        StylingOutcome
      >,
      recipe: { corner_radius: judged.corner_radius[0], line_width: judged.line_width[0] },
      tried: {
        class_def_style: probes.style.tried ?? '',
        diagram_config: probes.config ? describeConfigKeys(probes.config) : null
      }
    },
    detail: Object.fromEntries(Object.entries(judged).map(([key, value]) => [key, `${value[0]} (${value[1]})`]))
  }
}
