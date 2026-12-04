import { describe, expect, test } from 'vitest'

import { validateRenderRequest } from '../../src/validation/inputValidator.js'

const code = 'flowchart LR\n  A --> B'

describe('validateRenderRequest: hide_title / background_color / layout / elk', () => {
  test('defaults: hide_title false, background_color not set', () => {
    const result = validateRenderRequest({ code })
    expect(result.valid).toBe(true)
    expect(result.hideTitle).toBe(false)
    expect(result.backgroundColor).toBeUndefined()
  })

  test('hide_title must be a boolean', () => {
    expect(validateRenderRequest({ code, hide_title: true }).hideTitle).toBe(true)
    const bad = validateRenderRequest({ code, hide_title: 'true' })
    expect(bad.valid).toBe(false)
    expect(bad.error?.error_field).toBe('hide_title')
  })

  test.each(['transparent', '#FFFFFF', '#1f6fb4'])('background_color %s is accepted', (color) => {
    const result = validateRenderRequest({ code, background_color: color })
    expect(result.valid).toBe(true)
    expect(result.backgroundColor).toBe(color)
  })

  test.each(['white', '#FFF', '#FFFFFF80', 'rgb(0,0,0)', '#fff;x:y', 1])(
    'background_color %s is rejected with 400',
    (color) => {
      const result = validateRenderRequest({ code, background_color: color })
      expect(result.valid).toBe(false)
      expect(result.error?.status_code).toBe(400)
      expect(result.error?.error_field).toBe('background_color')
    }
  )

  test('layout accepts dagre and elk only', () => {
    expect(validateRenderRequest({ code, mermaid_config: { layout: 'elk' } }).mermaidConfig).toEqual({
      layout: 'elk'
    })
    const bad = validateRenderRequest({ code, mermaid_config: { layout: 'tidy-tree' } })
    expect(bad.valid).toBe(false)
    expect(bad.error?.error_field).toBe('mermaid_config.layout')
  })

  test('elk accepts typed options and drops unknown ones with unknown_key', () => {
    const result = validateRenderRequest({
      code,
      mermaid_config: {
        elk: {
          mergeEdges: true,
          nodePlacementStrategy: 'BRANDES_KOEPF',
          considerModelOrder: 'NODES_AND_EDGES',
          forceNodeModelOrder: false,
          keepEntryNodeOnTop: true,
          nodeSpacing: 40
        }
      }
    })
    expect(result.valid).toBe(true)
    expect(result.mermaidConfig?.elk).toEqual({
      mergeEdges: true,
      nodePlacementStrategy: 'BRANDES_KOEPF',
      considerModelOrder: 'NODES_AND_EDGES',
      forceNodeModelOrder: false,
      keepEntryNodeOnTop: true
    })
    expect(result.warnings).toContainEqual({
      code: 'unknown_key',
      detail: { key: 'mermaid_config.elk.nodeSpacing' }
    })
  })

  test('elk option values outside the type are rejected', () => {
    const result = validateRenderRequest({
      code,
      mermaid_config: { elk: { nodePlacementStrategy: 'FANCY' } }
    })
    expect(result.valid).toBe(false)
    expect(result.error?.error_field).toBe('mermaid_config.elk.nodePlacementStrategy')
    const typed = validateRenderRequest({ code, mermaid_config: { elk: { mergeEdges: 'yes' } } })
    expect(typed.valid).toBe(false)
  })
})
