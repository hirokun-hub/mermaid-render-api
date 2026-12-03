/**
 * The table GET /capabilities publishes is written by scripts/styling-support.ts.
 * A busy server (429 / 503 / 504) during the measurement must stop the run and
 * keep the existing table, instead of being recorded as "rejected".
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { generateSupportTable, readVersions } from '../../scripts/styling-support.js'
import {
  listAliasKeywords,
  listProbeTypeIds,
  measureType,
  readKeyword,
  type PostRender,
  type ProbeInspector,
  type RenderReply
} from '../helpers/stylingProbe.js'

const OLD_TABLE = '// the table from the last good measurement\n'
const VERSIONS = { mermaid: '0.0.0', mermaid_cli: '0.0.0', layout_elk: '0.0.0' }

/** Says "nothing changed" for every picture, so no browser is needed. */
const inspector: ProbeInspector = {
  diffPngs: async () => ({ differing: 0, total: 1, ratio: 0 }),
  countPixelsNear: async () => 0
} as unknown as ProbeInspector

const drawn: RenderReply = { status: 200, body: Buffer.from('png'), diagramWidth: 100, diagramHeight: 50 }

/** A stack frame as Mermaid's own errors carry it (thrown inside the page). */
const MERMAID_STACK = 'Db.addNode (https://bundle.invalid/app/node_modules/mermaid/dist/chunks/x.mjs:1:1)'

/**
 * A failed reply. By default it looks like Mermaid's answer about the diagram:
 * a reason, and a stack inside the Mermaid bundle. Pass `message` / `stderr`
 * for the other kinds (the server names no reason for its own unexpected errors).
 */
function failure(
  status: number,
  errorType: string,
  message: string | null = `${errorType} for a test`,
  stderr = `${message ?? ''}\n${MERMAID_STACK}`
): RenderReply {
  return {
    status,
    body: Buffer.from(JSON.stringify({ error_type: errorType, error_message: message, stderr })),
    diagramWidth: null,
    diagramHeight: null
  }
}

/** The themeCSS probe is the one that paints with the marker colour. */
function isThemeCssProbe(body: Record<string, unknown>): boolean {
  const config = body.mermaid_config as { themeCSS?: string } | undefined
  return Boolean(config?.themeCSS?.includes('#FF00FF'))
}

/** Answers every request as drawn, except the first themeCSS probe. */
function postFailingOnce(reply: RenderReply): PostRender {
  let failed = false
  return async (body) => {
    if (failed || !isThemeCssProbe(body)) return drawn
    failed = true
    return reply
  }
}

describe('scripts/styling-support.ts', () => {
  let dir: string
  let tableFile: string

  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined)
    dir = await mkdtemp(join(tmpdir(), 'styling-support-'))
    tableFile = join(dir, 'table.ts')
    await writeFile(tableFile, OLD_TABLE)
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(dir, { recursive: true, force: true })
  })

  const run = (post: PostRender, write = true) =>
    generateSupportTable({ post, inspector, readVersions: async () => VERSIONS, tableFile, outDir: join(dir, 'out'), write })

  test('writes one row per sample type, and an alias for a keyword measured to be the same', async () => {
    await run(async () => drawn)
    const written = await readFile(tableFile, 'utf8')
    for (const typeId of listProbeTypeIds()) {
      const keyword = readKeyword(typeId)
      expect(written).toContain(`"${keyword}": {`)
      for (const alias of listAliasKeywords(typeId)) expect(written).toContain(`"${alias}": "${keyword}"`)
    }
  })

  test('a keyword measured to differ from the main one gets a row of its own, not an alias', async () => {
    // Only diagrams written with `graph` react to the themeCSS probe.
    const inspectorSeeingGraph: ProbeInspector = {
      diffPngs: async () => ({ differing: 0, total: 1, ratio: 0 }),
      countPixelsNear: async (png: Buffer) => (png.toString() === 'graph themeCSS' ? 1000 : 0)
    } as unknown as ProbeInspector
    const post: PostRender = async (body) =>
      isThemeCssProbe(body) && String(body.code).startsWith('graph') ? { ...drawn, body: Buffer.from('graph themeCSS') } : drawn
    await generateSupportTable({
      post,
      inspector: inspectorSeeingGraph,
      readVersions: async () => VERSIONS,
      tableFile,
      outDir: join(dir, 'out'),
      write: true
    })
    const written = await readFile(tableFile, 'utf8')
    expect(written).toContain('"graph": {')
    expect(written).not.toContain('"graph": "flowchart"')
    expect(written).toContain('"flowchart-elk": "flowchart"')
  })

  test.each([
    [429, 'rate_limited'],
    [503, 'service_unavailable'],
    [504, 'timeout']
  ])('one %i during the measurement stops the run and keeps the existing table', async (status, errorType) => {
    await expect(run(postFailingOnce(failure(status, errorType)))).rejects.toThrow(`status ${status}`)
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  test('a failure to load the Mermaid bundle names its path but has no stack frame in it: the run stops and keeps the existing table', async () => {
    const reason =
      'Failed to fetch dynamically imported module: https://bundle.invalid/app/node_modules/mermaid/dist/chunks/x.mjs'
    // The same probe fails twice in the same way, and the sample is drawn right after.
    const loadFailure = failure(500, 'render_error', reason, `TypeError: ${reason}`)
    const post: PostRender = async (body) => (isThemeCssProbe(body) ? loadFailure : drawn)
    await expect(run(post)).rejects.toThrow('was not answered')
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  test('a second try that repeats the reason without the Mermaid stack frame does not confirm it: the run stops and keeps the existing table', async () => {
    const reason = 'There can be only one root.'
    const replies = [failure(500, 'render_error', reason), failure(500, 'render_error', reason, reason)]
    const post: PostRender = async (body) => (isThemeCssProbe(body) ? (replies.shift() ?? drawn) : drawn)
    await expect(run(post)).rejects.toThrow('failed differently on a second try')
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  test('one 500 without a reason (the server\'s own unexpected error) stops the run and keeps the existing table', async () => {
    await expect(run(postFailingOnce(failure(500, 'render_error', null, '')))).rejects.toThrow('was not answered')
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  test('a lost browser connection comes with a reason and can repeat: it still stops the run and keeps the existing table', async () => {
    // The same probe fails twice with the same reason, and the sample is drawn right after.
    const reason = 'Protocol error (Target.createTarget): Target closed'
    const lostConnection = failure(500, 'render_error', reason, reason)
    const post: PostRender = async (body) => (isThemeCssProbe(body) ? lostConnection : drawn)
    await expect(run(post)).rejects.toThrow('was not answered')
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  test('a 500 that does not repeat is not a fact about the diagram: the run stops and keeps the existing table', async () => {
    await expect(run(postFailingOnce(failure(500, 'render_error')))).rejects.toThrow('failed differently on a second try')
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  test('when the sample itself stops being drawn after a failure, the run stops and keeps the existing table', async () => {
    let broken = false
    const post: PostRender = async (body) => {
      if (isThemeCssProbe(body)) broken = true
      return broken ? failure(500, 'render_error') : drawn
    }
    await expect(run(post)).rejects.toThrow('the sample itself was not drawn')
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  describe('the versions from GET /capabilities', () => {
    const capabilitiesReply = (status: number, body: unknown) =>
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }))

    afterEach(() => vi.unstubAllGlobals())

    const runReadingVersions = () =>
      generateSupportTable({
        post: async () => drawn,
        inspector,
        readVersions: () => readVersions('http://capabilities.invalid'),
        tableFile,
        outDir: join(dir, 'out'),
        write: true
      })

    test('are written into the table when all three are there', async () => {
      capabilitiesReply(200, { versions: VERSIONS })
      await runReadingVersions()
      expect(await readFile(tableFile, 'utf8')).toContain('"layout_elk": "0.0.0"')
    })

    test.each([
      ['the request fails', 503, { error_type: 'service_unavailable' }, 'status 503'],
      ['versions is missing', 200, {}, 'no version for mermaid, mermaid_cli, layout_elk'],
      ['one version is missing', 200, { versions: { mermaid: '0.0.0', mermaid_cli: null } }, 'no version for mermaid_cli, layout_elk']
    ])('when %s, nothing is written and the existing table stays', async (_name, status, body, message) => {
      capabilitiesReply(status, body)
      await expect(runReadingVersions()).rejects.toThrow(message)
      const kept = await readFile(tableFile, 'utf8')
      expect(kept).toBe(OLD_TABLE)
      expect(kept).not.toContain('undefined')
    })
  })

  test('without --write the table file is not touched', async () => {
    await run(async () => drawn, false)
    expect(await readFile(tableFile, 'utf8')).toBe(OLD_TABLE)
  })

  test('only "the diagram cannot be drawn" counts as rejected', async () => {
    const typeId = listProbeTypeIds()[0]
    const rejecting: PostRender = async (body) => (isThemeCssProbe(body) ? failure(400, 'parse_error') : drawn)
    expect((await measureType(typeId, rejecting, inspector)).entry.tools.theme_css).toBe('rejected')

    const renderError: PostRender = async (body) => (isThemeCssProbe(body) ? failure(500, 'render_error') : drawn)
    expect((await measureType(typeId, renderError, inspector)).entry.tools.theme_css).toBe('rejected')

    // Mermaid's own errors can name their reason in stderr only (first line; a stack trace follows).
    const reasonInStderr = failure(500, 'render_error', null, `There can be only one root.\n${MERMAID_STACK}`)
    const stderrOnly: PostRender = async (body) => (isThemeCssProbe(body) ? reasonInStderr : drawn)
    expect((await measureType(typeId, stderrOnly, inspector)).entry.tools.theme_css).toBe('rejected')

    // Mermaid drew nothing: the page holds no SVG (no stack inside the bundle in this case).
    const noSvgReason = 'failed to find element matching selector "svg"'
    const noSvg: PostRender = async (body) =>
      isThemeCssProbe(body) ? failure(500, 'render_error', noSvgReason, `Error: ${noSvgReason}`) : drawn
    expect((await measureType(typeId, noSvg, inspector)).entry.tools.theme_css).toBe('rejected')

    const invalid: PostRender = async (body) => (isThemeCssProbe(body) ? failure(400, 'invalid_request') : drawn)
    await expect(measureType(typeId, invalid, inspector)).rejects.toThrow('status 400')
  })
})
