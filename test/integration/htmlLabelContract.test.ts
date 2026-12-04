/**
 * Contract kept on purpose: HTML in labels (style, <br>, <span>, <div>, <b>)
 * and data: images pass through with securityLevel strict.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { httpRequest } from '../helpers/http.js'
import { startTestServer } from '../helpers/server.js'

process.env.RENDERER_MODE = 'programmatic'

const ICON_CODE = readFileSync(
  join(process.cwd(), 'test/fixtures/render-compare/icon.mmd'),
  'utf8'
)

const HTML_CODE = [
  'flowchart LR',
  "  A[\"<div style='width:120px;text-align:left'><b>Bold</b><br><span style='color:#1f6fb4'>Blue</span></div>\"] --> B"
].join('\n')

async function renderSvg(baseUrl: string, code: string): Promise<string> {
  const res = await httpRequest(`${baseUrl}/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, format: 'svg' })
  })
  expect(res.status).toBe(200)
  return res.body.toString('utf8')
}

describe('HTML label contract', () => {
  test('style, <br>, <span>, <div>, <b> survive in labels', async () => {
    const server = await startTestServer()
    try {
      const svg = await renderSvg(server.baseUrl, HTML_CODE)
      expect(svg).toMatch(/<b>Bold<\/b>/)
      expect(svg).toMatch(/<br\s*\/?>/)
      expect(svg).toMatch(/<span style="color:\s*#1f6fb4;?">Blue<\/span>/)
      expect(svg).toMatch(/<div style="width:\s*120px;\s*text-align:\s*left;?">/)
    } finally {
      await server.close()
    }
  }, 60000)

  test('data: images in labels survive (height from style kept)', async () => {
    const server = await startTestServer()
    try {
      const svg = await renderSvg(server.baseUrl, ICON_CODE)
      const images = svg.match(/<img\b[^>]*>/g) ?? []
      expect(images).toHaveLength(2)
      for (const img of images) {
        expect(img).toMatch(/src="data:image\/png;base64,/)
        // Mermaid rewrites the img style (same before and after the update); the height stays.
        expect(img).toMatch(/height:\s*32px/)
      }
    } finally {
      await server.close()
    }
  }, 60000)
})
