import { describe, expect, test } from 'vitest'

import { formatWarningsHeader } from '../../src/server/warningHeader.js'
import { WarningCode, type Warning } from '../../src/utils/warnings.js'

const parse = (header: string) =>
  JSON.parse(header) as Array<Record<string, string>>

describe('formatWarningsHeader', () => {
  test('returns [] when there are no warnings', () => {
    expect(formatWarningsHeader([])).toBe('[]')
  })

  test('each entry has code, field, message and hint', () => {
    const header = formatWarningsHeader([
      { code: WarningCode.UnknownKey, detail: { key: 'mermaid_config.foo' } }
    ])
    const [entry] = parse(header)
    expect(entry.code).toBe('unknown_key')
    expect(entry.field).toBe('mermaid_config.foo')
    expect(entry.message.length).toBeGreaterThan(0)
    expect(entry.hint.length).toBeGreaterThan(0)
    expect(entry).not.toHaveProperty('value')
  })

  test('png_scale_reduced carries the requested and applied scale as value', () => {
    const [entry] = parse(
      formatWarningsHeader([
        { code: WarningCode.PngScaleReduced, detail: { requested: 3, applied: 2 } }
      ])
    )
    expect(entry).toMatchObject({ code: 'png_scale_reduced', field: 'scale', value: '3->2' })
  })

  test('user values: control characters removed and cut to 64 characters', () => {
    const family = `Evil\r\nX-Injected: 1\u0007${'a'.repeat(100)}`
    const header = formatWarningsHeader([
      {
        code: WarningCode.FontNotInstalled,
        detail: { family, field: 'code' }
      }
    ])
    expect(header).not.toMatch(/[\r\n\u0000-\u001f]/)
    const [entry] = parse(header)
    expect(entry.value.length).toBe(64)
    expect(entry.value.startsWith('EvilX-Injected: 1a')).toBe(true)
  })

  test('the header is ASCII only (non-ASCII is escaped as \\uXXXX)', () => {
    const header = formatWarningsHeader([
      {
        code: WarningCode.FontNotInstalled,
        detail: { family: '游ゴシック', field: 'code' }
      }
    ])
    expect(/^[\x20-\x7e]*$/.test(header)).toBe(true)
    expect(parse(header)[0].value).toBe('游ゴシック')
  })

  test('orders warnings that affect how to read the output first', () => {
    const warnings: Warning[] = [
      { code: WarningCode.UnknownKey, detail: { key: 'mermaid_config.a' } },
      { code: WarningCode.ScaleIgnoredForSvg, detail: {} },
      { code: WarningCode.FontNotInstalled, detail: { family: 'X', field: 'code' } },
      { code: WarningCode.HideTitleNoEffect, detail: {} },
      { code: WarningCode.OptionIgnoredInCliMode, detail: { field: 'background_color' } },
      { code: WarningCode.PngScaleReduced, detail: { requested: 3, applied: 1 } },
      { code: WarningCode.UnknownKey, detail: { key: 'mermaid_config.b' } }
    ]
    const codes = parse(formatWarningsHeader(warnings)).map((w) => `${w.code}:${w.field}`)
    expect(codes).toEqual([
      'png_scale_reduced:scale',
      'option_ignored_in_cli_mode:background_color',
      'hide_title_no_effect:hide_title',
      'font_not_installed:code',
      'scale_ignored_for_svg:scale',
      'unknown_key:mermaid_config.a',
      'unknown_key:mermaid_config.b'
    ])
  })

  test('at most 10 entries: the tail is cut and warnings_truncated is appended', () => {
    const warnings: Warning[] = Array.from({ length: 15 }, (_, i) => ({
      code: WarningCode.UnknownKey,
      detail: { key: `mermaid_config.k${i}` }
    }))
    warnings.push({ code: WarningCode.PngScaleReduced, detail: { requested: 3, applied: 2 } })
    const entries = parse(formatWarningsHeader(warnings))
    expect(entries).toHaveLength(10)
    expect(entries[0].code).toBe('png_scale_reduced')
    expect(entries[9]).toMatchObject({ code: 'warnings_truncated', value: '7' })
  })

  test('stays within 4096 bytes including the truncation notice', () => {
    const warnings: Warning[] = Array.from({ length: 9 }, (_, i) => ({
      code: WarningCode.FontNotInstalled,
      detail: { family: `${i}${'あ'.repeat(70)}`, field: 'code' }
    }))
    const header = formatWarningsHeader(warnings)
    expect(Buffer.byteLength(header)).toBeLessThanOrEqual(4096)
    const entries = parse(header)
    expect(entries[entries.length - 1].code).toBe('warnings_truncated')
    const kept = entries.length - 1
    expect(entries[entries.length - 1].value).toBe(String(9 - kept))
  })
})
