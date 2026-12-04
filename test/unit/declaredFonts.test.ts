import { describe, expect, test } from 'vitest'

import { collectDeclaredFontFamilies } from '../../src/renderer/declaredFonts.js'

describe('collectDeclaredFontFamilies', () => {
  test('reads themeVariables.fontFamily from the request', () => {
    expect(
      collectDeclaredFontFamilies({
        mermaidConfig: { themeVariables: { fontFamily: '"Noto Sans CJK JP", Foo Sans, sans-serif' } },
        code: 'flowchart LR\n  A --> B'
      })
    ).toEqual([
      { family: 'Noto Sans CJK JP', field: 'mermaid_config.themeVariables.fontFamily' },
      { family: 'Foo Sans', field: 'mermaid_config.themeVariables.fontFamily' },
      { family: 'sans-serif', field: 'mermaid_config.themeVariables.fontFamily' }
    ])
  })

  test('reads fontFamily in YAML front matter (plain and quoted)', () => {
    const code = `---\nconfig:\n  themeVariables:\n    fontFamily: "Bar Gothic", serif\n  fontFamily: Baz\n---\nflowchart LR\n  A --> B`
    expect(collectDeclaredFontFamilies({ code }).map((f) => f.family)).toEqual([
      'Bar Gothic',
      'serif',
      'Baz'
    ])
  })

  test('reads fontFamily in %%{init}%% JSON', () => {
    const code = `%%{init: {"themeVariables": {"fontFamily": "Qux, monospace"}}}%%\nflowchart LR\n  A --> B`
    expect(collectDeclaredFontFamilies({ code })).toEqual([
      { family: 'Qux', field: 'code' },
      { family: 'monospace', field: 'code' }
    ])
  })

  test('reads font-family in style statements and HTML labels', () => {
    const code = [
      'flowchart LR',
      "  A[\"<span style='font-family: &quot;Hoge Mincho&quot;, serif'>x</span>\"] --> B",
      '  style A fill:#fff,font-family:Fuga,color:#000',
      '  classDef big font-family:Piyo;'
    ].join('\n')
    expect(collectDeclaredFontFamilies({ code }).map((f) => f.family)).toEqual([
      'Hoge Mincho',
      'serif',
      'Fuga',
      'Piyo'
    ])
  })

  test('nothing declared', () => {
    expect(collectDeclaredFontFamilies({ code: 'flowchart LR\n  A --> B' })).toEqual([])
  })

  test('does not repeat the same family for the same field', () => {
    const code = 'flowchart LR\n  style A font-family:Fuga\n  style B font-family:Fuga'
    expect(collectDeclaredFontFamilies({ code })).toEqual([{ family: 'Fuga', field: 'code' }])
  })
})
