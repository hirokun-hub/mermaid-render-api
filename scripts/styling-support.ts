/**
 * Measures which styling tools reach which diagram type, and writes the table
 * that GET /capabilities publishes (src/server/stylingSupportTable.ts).
 *
 *   Print only:
 *     STYLING_SUPPORT_URL=http://localhost:3102 npx tsx scripts/styling-support.ts
 *   Print and write the table:
 *     STYLING_SUPPORT_URL=http://localhost:3102 npx tsx scripts/styling-support.ts --write
 *
 * The server address is passed only through the environment variable (never commit it).
 * The numbers behind each result go to tmp/styling-support/ (ignored by Git).
 *
 * When the server answers a probe with anything but "drawn" or "this diagram cannot
 * be drawn" (for example 429, 503, 504), the run stops with exit code 1 and writes
 * nothing: a busy server must not turn into "rejected" in the published table.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import type { StylingSupportEntry } from '../src/server/stylingShared.js'
import { ImageInspector } from '../test/helpers/imageInspect.js'
import {
  listAliasKeywords,
  listProbeTypeIds,
  measureType,
  sameOutcomes,
  type PostRender,
  type ProbeInspector
} from '../test/helpers/stylingProbe.js'

const TABLE_FILE = join(process.cwd(), 'src/server/stylingSupportTable.ts')
const OUT_DIR = join(process.cwd(), 'tmp/styling-support')

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value.replace(/\/+$/, '')
}

function postTo(url: string): PostRender {
  return async (body) => {
    const res = await fetch(`${url}/render`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const size = (name: string) => (res.ok ? Number(res.headers.get(name)) : null)
    return {
      status: res.status,
      body: Buffer.from(await res.arrayBuffer()),
      diagramWidth: size('x-diagram-width'),
      diagramHeight: size('x-diagram-height')
    }
  }
}

const VERSION_KEYS = ['mermaid', 'mermaid_cli', 'layout_elk'] as const

/**
 * The versions of the parts the measurement ran on, from GET /capabilities.
 * Throws instead of returning something incomplete: the table is TypeScript
 * source, and a missing value would be written as `undefined` and break the build.
 */
export async function readVersions(url: string): Promise<Record<string, string>> {
  const res = await fetch(`${url}/capabilities`)
  if (!res.ok) throw new Error(`GET /capabilities failed (status ${res.status}); the table was not written`)
  const versions = ((await res.json()) as { versions?: Record<string, unknown> }).versions
  const missing = VERSION_KEYS.filter((key) => typeof versions?.[key] !== 'string' || versions[key] === '')
  if (missing.length > 0) {
    throw new Error(`GET /capabilities has no version for ${missing.join(', ')}; the table was not written`)
  }
  return Object.fromEntries(VERSION_KEYS.map((key) => [key, versions?.[key] as string]))
}

function tableSource(
  versions: Record<string, string>,
  table: Record<string, StylingSupportEntry>,
  aliases: Record<string, string>
): string {
  return [
    '// Written by scripts/styling-support.ts (do not edit by hand).',
    "import type { StylingSupportEntry } from './stylingShared.js'",
    '',
    `export const STYLING_SUPPORT_MEASURED_WITH: Record<string, string | null> = ${JSON.stringify(versions, null, 2)}`,
    '',
    '// Other first-line keywords measured to give the same results as the keyword they point to.',
    `export const STYLING_SUPPORT_ALIASES: Record<string, string> = ${JSON.stringify(aliases, null, 2)}`,
    '',
    `export const STYLING_SUPPORT: Record<string, StylingSupportEntry> = ${JSON.stringify(table, null, 2)}`,
    ''
  ].join('\n')
}

export interface SupportTableRun {
  post: PostRender
  inspector: ProbeInspector
  readVersions: () => Promise<Record<string, string>>
  tableFile: string
  outDir: string
  /** false: measure and print only. */
  write: boolean
}

/**
 * Reads the versions and measures every type first, and writes afterwards, so a
 * failure on the way (readVersions or measureType throws) leaves the existing
 * table file untouched.
 */
export async function generateSupportTable(run: SupportTableRun): Promise<void> {
  // Read first: without the versions nothing may be written, so there is no point in measuring.
  const versions = await run.readVersions()
  const table: Record<string, StylingSupportEntry> = {}
  const aliases: Record<string, string> = {}
  const details: Record<string, Record<string, string>> = {}
  for (const typeId of listProbeTypeIds()) {
    const measured = await measureType(typeId, run.post, run.inspector)
    table[measured.keyword] = measured.entry
    details[measured.keyword] = measured.detail
    console.log(`${measured.keyword}: ${Object.values(measured.detail).join(' | ')}`)
    for (const aliasKeyword of listAliasKeywords(typeId)) {
      const alias = await measureType(typeId, run.post, run.inspector, aliasKeyword)
      details[aliasKeyword] = alias.detail
      // An alias is published as "see the main keyword" only when it was measured to be the same.
      const same = sameOutcomes(alias.entry, measured.entry)
      if (same) aliases[aliasKeyword] = measured.keyword
      else table[aliasKeyword] = alias.entry
      console.log(`${aliasKeyword}: ${same ? `same as ${measured.keyword}` : Object.values(alias.detail).join(' | ')}`)
    }
  }
  await mkdir(run.outDir, { recursive: true })
  await writeFile(join(run.outDir, 'details.json'), JSON.stringify(details, null, 2))
  if (!run.write) return
  await writeFile(run.tableFile, tableSource(versions, table, aliases))
  console.log(`wrote ${run.tableFile}`)
}

async function main(): Promise<void> {
  const url = requireEnv('STYLING_SUPPORT_URL')
  const inspector = await ImageInspector.launch()
  try {
    await generateSupportTable({
      post: postTo(url),
      inspector,
      readVersions: () => readVersions(url),
      tableFile: TABLE_FILE,
      outDir: OUT_DIR,
      write: process.argv.includes('--write')
    })
  } finally {
    await inspector.close()
  }
}

// Run only as a script: the unit test imports generateSupportTable without starting a browser.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
  })
}
