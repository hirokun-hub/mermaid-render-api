/**
 * A1: GET /capabilities tells what can be requested, and it matches the
 * real validation.
 */
import { describe, expect, test } from 'vitest'

import { baseUrl, postRender } from './helpers.js'

interface Capabilities {
  request_fields: Record<string, Record<string, unknown>>
  config_sources: Record<string, unknown>
  response_headers: Record<string, string>
  limits: Record<string, unknown> & {
    max_png_pixels: number
    timeout_ms: { min: number; max: number; default: number }
    scale: { min: number; max: number; default: number }
  }
  defaults: Record<string, unknown>
  fonts: string[]
  warnings: Array<{ code: string }>
  recipes: Record<string, unknown>
  limitations: string[]
  versions: Record<string, string>
}

async function getCapabilities(): Promise<{ status: number; type: string | null; body: Capabilities }> {
  const res = await fetch(`${baseUrl()}/capabilities`)
  return { status: res.status, type: res.headers.get('content-type'), body: (await res.json()) as Capabilities }
}

describe('A1 capabilities', () => {
  test('200 JSON with every section', async () => {
    const { status, type, body } = await getCapabilities()
    expect(status).toBe(200)
    expect(type).toContain('application/json')
    for (const key of [
      'request_fields',
      'config_sources',
      'response_headers',
      'limits',
      'defaults',
      'fonts',
      'warnings',
      'recipes',
      'limitations',
      'versions'
    ]) {
      expect(body).toHaveProperty(key)
    }
    expect(body.limitations.length).toBeGreaterThan(0)
    expect(body.versions.mermaid).toMatch(/^11\./)
    expect(body.warnings.map((w) => w.code)).toContain('png_scale_reduced')
  })

  test('ranges and accepted values match the real validation', async () => {
    const { body } = await getCapabilities()
    const scale = body.request_fields.scale as { min: number; max: number; default: number }
    const timeout = body.request_fields.timeout_ms as { min: number; max: number }
    const code = 'flowchart LR\n  A --> B'

    expect((await postRender({ code, format: 'png', scale: scale.max })).status).toBe(200)
    expect((await postRender({ code, format: 'png', scale: scale.max + 1 })).status).toBe(400)
    expect((await postRender({ code, format: 'png', scale: scale.min - 1 })).status).toBe(400)
    expect((await postRender({ code, timeout_ms: timeout.min - 1 })).status).toBe(400)
    expect((await postRender({ code, timeout_ms: timeout.max + 1 })).status).toBe(400)
    expect((await postRender({ code, hide_title: 'yes' })).status).toBe(400)

    const layouts = (body.request_fields.mermaid_config.layout as { accepted: string[] }).accepted
    expect(layouts).toEqual(['dagre', 'elk'])
    expect((await postRender({ code, mermaid_config: { layout: 'nope' } })).status).toBe(400)
    expect(body.request_fields.hide_title.default).toBe(false)
    expect(body.request_fields.background_color.default).toBe('transparent')
    expect(scale.default).toBe(3)
  })

  test('the PNG pixel limit equals the server limit (default 12,000,000)', async () => {
    const { body } = await getCapabilities()
    const expected = Number(process.env.E2E_EXPECTED_MAX_PNG_PIXELS ?? 12_000_000)
    expect(body.limits.max_png_pixels).toBe(expected)
  })

  test('fonts include Noto Sans CJK JP', async () => {
    const { body } = await getCapabilities()
    expect(body.fonts).toContain('Noto Sans CJK JP')
  })

  test('recipes and config sources are described', async () => {
    const { body } = await getCapabilities()
    expect(body.recipes).toHaveProperty('equal_box_size')
    expect(body.recipes).toHaveProperty('icons')
    expect(body.recipes).toHaveProperty('elk')
    expect(body.config_sources).toHaveProperty('precedence')
  })
})
