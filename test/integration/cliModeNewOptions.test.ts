/**
 * CLI mode (RENDERER_MODE=cli): the drawing stays as it is, the size headers
 * still give the real diagram size, and HTTP-only options are ignored with
 * option_ignored_in_cli_mode. hide_title works in both modes.
 */
import { describe, expect, test } from 'vitest'

import { httpRequest } from '../helpers/http.js'
import { startTestServer } from '../helpers/server.js'
import { parseSvgViewBoxWidth } from '../helpers/svgCompare.js'

process.env.RENDERER_MODE = 'cli'

const WIDE =
  'flowchart LR\n  A["Receive the request"] --> B["Validate every field"] --> C["Prepare the config"] --> ' +
  'D["Render in the browser"] --> E["Measure the size"] --> F["Return the image"]'

const ELK_CODE = 'flowchart LR\n  A --> B\n  A --> C\n  B --> D\n  C --> D\n  A --> D'

async function render(baseUrl: string, body: Record<string, unknown>) {
  const res = await httpRequest(`${baseUrl}/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const header = res.headers['x-render-warnings']
  return {
    ...res,
    text: res.body.toString('utf8'),
    warnings: (typeof header === 'string' ? JSON.parse(header) : []) as Array<{
      code: string
      field: string
    }>
  }
}

describe('CLI mode with the new options', () => {
  test('wide PNG: X-Diagram-Width equals the SVG viewBox width (not PNG / scale)', async () => {
    const server = await startTestServer()
    try {
      const svg = await render(server.baseUrl, { code: WIDE, format: 'svg' })
      const viewBoxWidth = parseSvgViewBoxWidth(svg.text)
      expect(viewBoxWidth).toBeGreaterThan(784)

      const png = await render(server.baseUrl, { code: WIDE, format: 'png' })
      expect(png.status).toBe(200)
      expect(Number(png.headers['x-diagram-width'])).toBeCloseTo(viewBoxWidth, 1)
      expect(Number(png.headers['x-image-width'])).toBe(png.body.readUInt32BE(16))
      expect(png.headers['x-image-scale']).toBe('3')
    } finally {
      await server.close()
    }
  }, 60000)

  test('HTTP layout: "elk" is not applied and is reported; front matter ELK still works', async () => {
    const server = await startTestServer()
    try {
      const dagre = await render(server.baseUrl, { code: ELK_CODE, format: 'svg' })
      const httpElk = await render(server.baseUrl, {
        code: ELK_CODE,
        format: 'svg',
        mermaid_config: { layout: 'elk', elk: { mergeEdges: true } }
      })
      expect(httpElk.status).toBe(200)
      expect(httpElk.headers['x-diagram-width']).toBe(dagre.headers['x-diagram-width'])
      expect(httpElk.headers['x-diagram-height']).toBe(dagre.headers['x-diagram-height'])
      expect(httpElk.warnings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ code: 'option_ignored_in_cli_mode', field: 'mermaid_config.layout' }),
          expect.objectContaining({ code: 'option_ignored_in_cli_mode', field: 'mermaid_config.elk' })
        ])
      )

      const frontMatterElk = await render(server.baseUrl, {
        code: `---\nconfig:\n  layout: elk\n---\n${ELK_CODE}`,
        format: 'svg'
      })
      expect(frontMatterElk.status).toBe(200)
      const sameAsDagre =
        frontMatterElk.headers['x-diagram-width'] === dagre.headers['x-diagram-width'] &&
        frontMatterElk.headers['x-diagram-height'] === dagre.headers['x-diagram-height']
      expect(sameAsDagre).toBe(false)
      expect(frontMatterElk.warnings).toEqual([])
    } finally {
      await server.close()
    }
  }, 60000)

  test('background_color is reported as ignored; hide_title still works', async () => {
    const server = await startTestServer()
    try {
      const res = await render(server.baseUrl, {
        code: '---\ntitle: CLI title\n---\nflowchart LR\n  A --> B',
        format: 'svg',
        background_color: '#FFFFFF',
        hide_title: true
      })
      expect(res.status).toBe(200)
      expect(res.text).not.toContain('CLI title')
      expect(res.warnings).toEqual([
        expect.objectContaining({ code: 'option_ignored_in_cli_mode', field: 'background_color' })
      ])
    } finally {
      await server.close()
    }
  }, 60000)
})
