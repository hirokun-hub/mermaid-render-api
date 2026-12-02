/**
 * A6: ELK settings in mermaid_config (layout, elk) take effect.
 */
import { describe, expect, test } from 'vitest'

import { postRender } from './helpers.js'

const CODE = [
  'flowchart LR',
  '  A["Client"] --> B["API"]',
  '  B --> C["Validator"]',
  '  B --> D["Renderer"]',
  '  C --> D',
  '  D --> E["Browser"]',
  '  D --> F["Post process"]',
  '  A --> F'
].join('\n')

function nodePositions(svg: string): string[] {
  return [...svg.matchAll(/<g class="node[^"]*"[^>]*transform="translate\(([^)]*)\)"/g)].map(
    (m) => m[1]
  )
}

describe('A6 ELK config', () => {
  test('layout: "elk" changes the layout', async () => {
    const dagre = await postRender({ code: CODE, format: 'svg' })
    const elk = await postRender({ code: CODE, format: 'svg', mermaid_config: { layout: 'elk' } })
    expect(dagre.status).toBe(200)
    expect(elk.status).toBe(200)
    const changed =
      dagre.headers.get('x-diagram-width') !== elk.headers.get('x-diagram-width') ||
      dagre.headers.get('x-diagram-height') !== elk.headers.get('x-diagram-height') ||
      JSON.stringify(nodePositions(dagre.text)) !== JSON.stringify(nodePositions(elk.text))
    expect(changed).toBe(true)
    expect(elk.warnings).toEqual([])
  })

  test('elk.mergeEdges: true is accepted without warnings', async () => {
    const res = await postRender({
      code: CODE,
      format: 'svg',
      mermaid_config: { layout: 'elk', elk: { mergeEdges: true } }
    })
    expect(res.status).toBe(200)
    expect(res.warnings).toEqual([])
  })

  test('an unknown elk option gives unknown_key', async () => {
    const res = await postRender({
      code: CODE,
      format: 'svg',
      mermaid_config: { layout: 'elk', elk: { nodeSpacing: 40 } }
    })
    expect(res.status).toBe(200)
    expect(res.warnings).toContainEqual(
      expect.objectContaining({ code: 'unknown_key', field: 'mermaid_config.elk.nodeSpacing' })
    )
  })
})
