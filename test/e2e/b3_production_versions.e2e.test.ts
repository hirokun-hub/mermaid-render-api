/**
 * B3: after the switch, production runs the image that passed the 3101 trial,
 * and the record holds its versions, image id and the way back.
 * Runs only after a deployment: `npm run test:e2e:production` (not part of `npm run test:e2e`).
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
const CONTAINER_PORT = '3000/tcp'
const RECORD = join(
  process.cwd(),
  'docs/specs/001_2026-12-02_AIが操りやすい描画API_実測記録.md'
)
const STEP11_HEADING = '## 2026-12-03 Phase 2 step 11'
const ROLLBACK_HEADING = '### 戻す手順'
const TRIAL_HEADING = '### 戻す手順の試し（3101）'

// How each /capabilities version is named in the record's version table.
const RECORD_LABELS: Record<string, string> = {
  mermaid: 'Mermaid',
  mermaid_cli: 'mermaid-cli',
  layout_elk: 'layout-elk'
}

interface ContainerState {
  image: string
  running: boolean
  hostPorts: string[]
}

async function inspectContainer(): Promise<ContainerState> {
  const { stdout } = await execFileAsync('docker', ['inspect', CONTAINER])
  const [info] = JSON.parse(stdout) as Array<{
    Image: string
    State: { Running: boolean }
    NetworkSettings: { Ports: Record<string, Array<{ HostPort: string }> | null> }
  }>
  const bindings = info.NetworkSettings.Ports[CONTAINER_PORT] ?? []
  return {
    image: info.Image,
    running: info.State.Running,
    hostPorts: bindings.map((binding) => binding.HostPort)
  }
}

/** The part of `text` from `heading` up to the next heading of the same level. */
function sectionOf(text: string, heading: string): string {
  const start = text.indexOf(heading)
  expect(start, `the record has "${heading}"`).toBeGreaterThanOrEqual(0)
  const level = heading.split(' ')[0]
  const next = text.indexOf(`\n${level} `, start + heading.length)
  return next === -1 ? text.slice(start) : text.slice(start, next)
}

async function readStep11Section(): Promise<string> {
  return sectionOf(await readFile(RECORD, 'utf8'), STEP11_HEADING)
}

describe('B3 production versions', () => {
  test('the server under test is the running production container', async () => {
    const state = await inspectContainer()
    expect(state.running, `${CONTAINER} is running`).toBe(true)
    // A host port is bound by one container only, so this ties the HTTP checks to this container.
    const urlPort = new URL(baseUrl()).port
    expect(state.hostPorts, `${CONTAINER} publishes the port of E2E_BASE_URL`).toContain(urlPort)
  })

  test('the production container runs the image that passed step 10', async () => {
    const state = await inspectContainer()
    expect(state.image).toBe(requireEnv('E2E_EXPECTED_IMAGE_ID'))
  })

  test('/readyz answers 200', async () => {
    const res = await fetch(`${baseUrl()}/readyz`)
    expect(res.status).toBe(200)
  })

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

  test('the record holds the image id and a complete way back', async () => {
    const section = await readStep11Section()
    expect(section).toContain(requireEnv('E2E_EXPECTED_IMAGE_ID'))
    const rollback = sectionOf(section, ROLLBACK_HEADING)
    // Retag the rollback image, start without building, and check the running image id.
    expect(rollback).toMatch(
      /docker image tag mermaid-render-api:rollback-\d{8} mermaid-render-api-mermaid-render-api:latest/
    )
    expect(rollback).toMatch(/up -d --no-build mermaid-render-api\b/)
    expect(rollback).toMatch(/docker inspect mermaid-render-api-mermaid-render-api-1 --format '\{\{\.Image\}\}'/)
  })

  test('the record shows the 3101 trial in both directions', async () => {
    const trial = sectionOf(await readFile(RECORD, 'utf8'), TRIAL_HEADING)
    // Each direction: id matches, /readyz 200, SVG and PNG both returned.
    for (const target of ['戻す用（今の本番と同じ）', '候補']) {
      expect(trial).toContain(`| ${target} | 記録と一致 | 200 | どちらも 200、画像が返った |`)
    }
  })
})
