/**
 * Shared helpers for e2e tests.
 *
 *   E2E_BASE_URL  server under test (for example http://127.0.0.1:3102). Required.
 *   E2E_IMAGE     Docker image under test (B1, and A4's small-limit container).
 */
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface WarningEntry {
  code: string
  field: string
  message: string
  hint: string
  value?: string
}

export interface RenderResponse {
  status: number
  headers: Headers
  body: Buffer
  text: string
  warnings: WarningEntry[]
}

export function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`${name} is required for e2e tests`)
  }
  return value
}

export function baseUrl(): string {
  return requireEnv('E2E_BASE_URL').replace(/\/+$/, '')
}

export async function postRender(
  body: Record<string, unknown>,
  url = baseUrl()
): Promise<RenderResponse> {
  const res = await fetch(`${url}/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const buffer = Buffer.from(await res.arrayBuffer())
  const header = res.headers.get('x-render-warnings')
  return {
    status: res.status,
    headers: res.headers,
    body: buffer,
    text: buffer.toString('utf8'),
    warnings: header ? (JSON.parse(header) as WarningEntry[]) : []
  }
}

export function numberHeader(res: RenderResponse, name: string): number {
  const raw = res.headers.get(name)
  if (raw === null) throw new Error(`header ${name} is missing`)
  return Number(raw)
}

/** Starts a container with the production runtime settings (see the script). */
export async function startContainer(input: {
  image: string
  name: string
  port: number
  env?: Record<string, string>
}): Promise<string> {
  const envArgs = Object.entries(input.env ?? {}).flatMap(([key, value]) => [
    '-e',
    `${key}=${value}`
  ])
  await execFileAsync(
    join(process.cwd(), 'scripts/e2e-run-container.sh'),
    [input.image, input.name, String(input.port), ...envArgs],
    { timeout: 120000 }
  )
  return `http://127.0.0.1:${input.port}`
}

export async function removeContainer(name: string): Promise<void> {
  await execFileAsync('docker', ['rm', '-f', name]).catch(() => undefined)
}

export async function dockerRun(image: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    'docker',
    ['run', '--rm', '--entrypoint', 'sh', image, '-c', args.join(' ')],
    { timeout: 120000 }
  )
  return stdout
}

/**
 * A flowchart of `rows` chains with `cols` boxes each. Box size is fixed by an
 * HTML label, so the diagram size is predictable: roughly
 * cols x (boxWidth + gaps) by rows x (boxHeight + gaps).
 */
export function gridDiagram(rows: number, cols: number, boxWidth: number, boxHeight: number): string {
  const lines = ['flowchart LR']
  for (let r = 0; r < rows; r += 1) {
    const chain: string[] = []
    for (let c = 0; c < cols; c += 1) {
      chain.push(`n${r}_${c}["<div style='width:${boxWidth}px;height:${boxHeight}px'>${r}-${c}</div>"]`)
    }
    lines.push(`  ${chain.join(' --> ')}`)
  }
  return lines.join('\n')
}

export const WIDE_FLOWCHART =
  'flowchart LR\n' +
  '  A["Receive the request"] --> B["Validate every field"] --> C["Prepare the config"] --> ' +
  'D["Render in the browser"] --> E["Measure the size"] --> F["Take the screenshot"] --> G["Return the image"]'

export const TITLED_FLOWCHART =
  '---\ntitle: "A diagram title"\nconfig:\n  theme: neutral\n---\nflowchart LR\n  A["Start"] --> B["End"]'
