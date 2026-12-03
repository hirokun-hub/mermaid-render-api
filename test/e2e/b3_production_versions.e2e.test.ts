/**
 * B3: after the switch, production runs the image that passed the 3101 trial,
 * and the record holds its versions, image id and the way back.
 *
 *   E2E_BASE_URL           production server
 *   E2E_EXPECTED_IMAGE_ID  image id that passed step 10 (sha256:...)
 *   E2E_CONTAINER          production container name (default below)
 */
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'

import { describe, expect, test } from 'vitest'

import { baseUrl, requireEnv } from './helpers.js'

const execFileAsync = promisify(execFile)
const CONTAINER = process.env.E2E_CONTAINER ?? 'mermaid-render-api-mermaid-render-api-1'
const RECORD = join(
  process.cwd(),
  'docs/specs/001_2026-12-02_AIが操りやすい描画API_実測記録.md'
)
const STEP11_HEADING = '## 2026-12-03 Phase 2 step 11'

// How each /capabilities version is named in the record's version table.
const RECORD_LABELS: Record<string, string> = {
  mermaid: 'Mermaid',
  mermaid_cli: 'mermaid-cli',
  layout_elk: 'layout-elk'
}

/** The step 11 section of the record (up to the next top-level section). */
async function readStep11Section(): Promise<string> {
  const record = await readFile(RECORD, 'utf8')
  const start = record.indexOf(STEP11_HEADING)
  expect(start, 'the record has a step 11 section').toBeGreaterThanOrEqual(0)
  const next = record.indexOf('\n## ', start + STEP11_HEADING.length)
  return next === -1 ? record.slice(start) : record.slice(start, next)
}

describe('B3 production versions', () => {
  test('/capabilities versions match the record', async () => {
    const res = await fetch(`${baseUrl()}/capabilities`)
    expect(res.status).toBe(200)
    const { versions } = (await res.json()) as { versions: Record<string, string> }
    const section = await readStep11Section()
    for (const [key, label] of Object.entries(RECORD_LABELS)) {
      expect(versions[key], `versions.${key}`).toBeTruthy()
      expect(section).toContain(`| ${label} | ${versions[key]} |`)
    }
  })

  test('/readyz answers 200', async () => {
    const res = await fetch(`${baseUrl()}/readyz`)
    expect(res.status).toBe(200)
  })

  test('the production container runs the image that passed step 10', async () => {
    const expected = requireEnv('E2E_EXPECTED_IMAGE_ID')
    const { stdout } = await execFileAsync('docker', ['inspect', '--format', '{{.Image}}', CONTAINER])
    expect(stdout.trim()).toBe(expected)
  })

  test('the record holds the image id, the way back and the 3101 trial', async () => {
    const expected = requireEnv('E2E_EXPECTED_IMAGE_ID')
    const section = await readStep11Section()
    expect(section).toContain(expected)
    expect(section).toMatch(/mermaid-render-api:rollback-\d{8}/)
    expect(section).toContain('up -d --no-build')
    const record = await readFile(RECORD, 'utf8')
    expect(record).toContain('### 戻す手順の試し（3101）')
    expect(record).toMatch(/\| 戻す用（今の本番と同じ） \| 記録と一致 \| 200 \|/)
  })
})
