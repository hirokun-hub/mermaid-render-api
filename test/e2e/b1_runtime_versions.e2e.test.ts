/**
 * B1: base and parts are the new versions, the image builds, and it starts.
 * Needs E2E_IMAGE. With E2E_BUILD=1 the image is built from this checkout first.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import { afterAll, describe, expect, test } from 'vitest'

import { dockerRun, removeContainer, requireEnv, startContainer } from './helpers.js'

const execFileAsync = promisify(execFile)
const CONTAINER = 'mra-e2e-b1'
const PORT = Number(process.env.E2E_B1_PORT ?? 3105)

describe('B1 runtime versions', () => {
  const image = requireEnv('E2E_IMAGE')

  afterAll(async () => {
    await removeContainer(CONTAINER)
  })

  test('the image builds from this branch', async () => {
    if (process.env.E2E_BUILD !== '1') {
      // The image under test was built beforehand (Phase 2 must not rebuild).
      const { stdout } = await execFileAsync('docker', ['image', 'inspect', '--format', '{{.Id}}', image])
      expect(stdout.trim()).toMatch(/^sha256:/)
      return
    }
    await execFileAsync('docker', ['build', '-t', image, '.'], {
      timeout: 1_200_000,
      maxBuffer: 64 * 1024 * 1024
    })
  }, 1_300_000)

  test('versions inside the image', async () => {
    const out = await dockerRun(image, [
      'cat /etc/debian_version;',
      'node -v;',
      '$PUPPETEER_EXECUTABLE_PATH --version;',
      'cd /app && for p in puppeteer @mermaid-js/mermaid-cli mermaid; do',
      'node -p "require(\\"/app/node_modules/$p/package.json\\").version"; done'
    ])
    const [debian, node, chromium, puppeteer, cli, mermaid] = out.trim().split('\n')
    expect(debian).toMatch(/^13\./)
    expect(node).toMatch(/^v24\./)
    expect(chromium).toMatch(/Chromium 156\./)
    expect(puppeteer).toBe('25.16.0')
    expect(cli).toBe('11.17.1')
    expect(mermaid).toBe('11.17.2')
  })

  test('the started container answers /readyz with 200', async () => {
    const url = await startContainer({ image, name: CONTAINER, port: PORT })
    const res = await fetch(`${url}/readyz`)
    expect(res.status).toBe(200)
  })
})
