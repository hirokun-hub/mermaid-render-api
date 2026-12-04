/**
 * A2: hide_title removes the front matter title; background_color sets the
 * image background.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import { ImageInspector, readSvgViewBox } from '../helpers/imageInspect.js'
import { numberHeader, postRender, TITLED_FLOWCHART } from './helpers.js'

const TITLE_TEXT = 'A diagram title'

describe('A2 hide_title and background_color', () => {
  let inspector: ImageInspector

  beforeAll(async () => {
    inspector = await ImageInspector.launch()
  })

  afterAll(async () => {
    await inspector.close()
  })

  test('hide_title removes the title text and the title band height', async () => {
    const withTitle = await postRender({ code: TITLED_FLOWCHART, format: 'svg' })
    const hidden = await postRender({ code: TITLED_FLOWCHART, format: 'svg', hide_title: true })
    expect(withTitle.status).toBe(200)
    expect(hidden.status).toBe(200)
    expect(withTitle.text).toContain(TITLE_TEXT)
    expect(hidden.text).not.toContain(TITLE_TEXT)
    const heightWith = numberHeader(withTitle, 'x-diagram-height')
    const heightHidden = numberHeader(hidden, 'x-diagram-height')
    // The title band is tens of px tall (54px in the usage report).
    expect(heightWith - heightHidden).toBeGreaterThan(20)
    expect(hidden.warnings).toEqual([])
  })

  test('no title: hide_title_no_effect', async () => {
    const res = await postRender({ code: 'flowchart LR\n  A --> B', format: 'svg', hide_title: true })
    expect(res.status).toBe(200)
    expect(res.warnings.map((w) => w.code)).toContain('hide_title_no_effect')
  })

  test('one-line { ... } front matter: title and theme kept, hide_title_unsupported_format', async () => {
    const code = '---\n{title: "Flow title", config: {theme: neutral}}\n---\nflowchart LR\n  A --> B'
    const plain = await postRender({ code, format: 'svg' })
    const res = await postRender({ code, format: 'svg', hide_title: true })
    expect(res.status).toBe(200)
    expect(res.text).toContain('Flow title')
    expect(readSvgViewBox(res.text)).toEqual(readSvgViewBox(plain.text))
    // The neutral theme is still applied (same drawing as without hide_title).
    expect(res.text.replace(/mermaid-[0-9a-f-]{36}/g, 'ID')).toBe(
      plain.text.replace(/mermaid-[0-9a-f-]{36}/g, 'ID')
    )
    expect(res.warnings.map((w) => w.code)).toContain('hide_title_unsupported_format')
  })

  test('anchored title referenced from config: drawn as is, hide_title_unsupported_format', async () => {
    const code = '---\ntitle: &theme neutral\nconfig:\n  theme: *theme\n---\nflowchart LR\n  A --> B'
    const plain = await postRender({ code, format: 'svg' })
    const res = await postRender({ code, format: 'svg', hide_title: true })
    expect(plain.status).toBe(200)
    expect(res.status).toBe(200)
    expect(readSvgViewBox(res.text)).toEqual(readSvgViewBox(plain.text))
    expect(res.warnings.map((w) => w.code)).toContain('hide_title_unsupported_format')
  })

  test('background_color #FFFFFF: PNG corners are opaque white', async () => {
    const res = await postRender({
      code: 'flowchart LR\n  A --> B',
      format: 'png',
      background_color: '#FFFFFF'
    })
    expect(res.status).toBe(200)
    for (const px of await inspector.cornerPixels(res.body)) {
      expect(px).toEqual({ r: 255, g: 255, b: 255, a: 255 })
    }
  })

  test('SVG shown as an image: white corners with #FFFFFF, transparent without', async () => {
    const white = await postRender({
      code: 'flowchart LR\n  A --> B',
      format: 'svg',
      background_color: '#FFFFFF'
    })
    const plain = await postRender({ code: 'flowchart LR\n  A --> B', format: 'svg' })
    for (const px of await inspector.cornerPixels(await inspector.rasterizeSvg(white.text))) {
      expect(px).toEqual({ r: 255, g: 255, b: 255, a: 255 })
    }
    for (const px of await inspector.cornerPixels(await inspector.rasterizeSvg(plain.text))) {
      expect(px.a).toBe(0)
    }
  })

  test('an invalid color is 400 with error_field background_color', async () => {
    for (const color of ['white', '#FFF', 'red;background:url(x)', '#GGGGGG']) {
      const res = await postRender({ code: 'flowchart LR\n  A --> B', background_color: color })
      expect(res.status).toBe(400)
      expect(JSON.parse(res.text).error_field).toBe('background_color')
    }
  })
})
