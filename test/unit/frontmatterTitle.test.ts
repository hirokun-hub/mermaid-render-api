import { describe, expect, test } from 'vitest'

import { removeFrontmatterTitle } from '../../src/renderer/frontmatterTitle.js'

const BODY = 'flowchart LR\n  A --> B\n'

describe('removeFrontmatterTitle: removed', () => {
  test.each([
    ['plain', 'title: 題名'],
    ['double quoted', 'title: "題名: with colon"'],
    ['single quoted', "title: 'It''s a title'"],
    ['double-quoted key', '"title": 題名'],
    ['single-quoted key', "'title': 題名"],
    ['trailing comment', 'title: 題名 # note']
  ])('%s', (_name, titleLine) => {
    const code = `---\n${titleLine}\nconfig:\n  theme: neutral\n---\n${BODY}`
    expect(removeFrontmatterTitle(code)).toEqual({
      code: `---\nconfig:\n  theme: neutral\n---\n${BODY}`,
      result: 'removed'
    })
  })

  test('block scalar (> and |-) with its indented lines', () => {
    for (const indicator of ['>', '|-', '>+', '|2']) {
      const code = `---\ntitle: ${indicator}\n  first line\n\n  second line\nconfig:\n  theme: neutral\n---\n${BODY}`
      expect(removeFrontmatterTitle(code)).toEqual({
        code: `---\nconfig:\n  theme: neutral\n---\n${BODY}`,
        result: 'removed'
      })
    }
  })

  test('plain value continued on indented lines', () => {
    const code = `---\ntitle: a long\n  title\nconfig:\n  theme: neutral\n---\n${BODY}`
    expect(removeFrontmatterTitle(code).code).toBe(
      `---\nconfig:\n  theme: neutral\n---\n${BODY}`
    )
  })

  test('keeps config after the title untouched', () => {
    const code = `---\nconfig:\n  theme: forest\n  flowchart:\n    curve: linear\ntitle: x\n---\n${BODY}`
    const out = removeFrontmatterTitle(code)
    expect(out.result).toBe('removed')
    expect(out.code).toBe(
      `---\nconfig:\n  theme: forest\n  flowchart:\n    curve: linear\n---\n${BODY}`
    )
  })

  test('drops the whole front matter when only the title was in it', () => {
    expect(removeFrontmatterTitle(`---\ntitle: x\n---\n${BODY}`)).toEqual({
      code: BODY,
      result: 'removed'
    })
  })

  test('CRLF line endings are kept', () => {
    const code = `---\r\ntitle: x\r\nconfig:\r\n  theme: neutral\r\n---\r\nflowchart LR\r\n  A --> B\r\n`
    expect(removeFrontmatterTitle(code).code).toBe(
      `---\r\nconfig:\r\n  theme: neutral\r\n---\r\nflowchart LR\r\n  A --> B\r\n`
    )
  })
})

describe('removeFrontmatterTitle: not_found', () => {
  test.each([
    ['no front matter', BODY],
    ['front matter without title', `---\nconfig:\n  theme: neutral\n---\n${BODY}`],
    ['indented title inside config', `---\nconfig:\n  title: inner\n---\n${BODY}`],
    ['title in the diagram body (gantt)', 'gantt\n  title Release\n  dateFormat YYYY-MM-DD\n'],
    ['title: line outside front matter', 'flowchart LR\n%% title: x\n  A --> B\n']
  ])('%s', (_name, code) => {
    expect(removeFrontmatterTitle(code)).toEqual({ code, result: 'not_found' })
  })
})

describe('removeFrontmatterTitle: unsupported_format (input unchanged)', () => {
  test.each([
    ['flow mapping on one line', `---\n{title: 題名, config: {theme: neutral}}\n---\n${BODY}`],
    [
      'anchored title referenced from config',
      `---\ntitle: &theme neutral\nconfig:\n  theme: *theme\n---\n${BODY}`
    ],
    ['tagged value', `---\ntitle: !!str 題名\n---\n${BODY}`],
    ['alias value', `---\ntitle: *name\n---\n${BODY}`],
    ['flow sequence value', `---\ntitle: [a, b]\n---\n${BODY}`],
    ['flow mapping value', `---\ntitle: {a: b}\n---\n${BODY}`],
    ['two top-level titles', `---\ntitle: a\ntitle: b\n---\n${BODY}`],
    ['quoted string over several lines', `---\ntitle: "first\n  second"\n---\n${BODY}`],
    ['empty value (nested content)', `---\ntitle:\n  - a\n---\n${BODY}`],
    ['anchored key', `---\n&k title: x\n---\n${BODY}`]
  ])('%s', (_name, code) => {
    expect(removeFrontmatterTitle(code)).toEqual({ code, result: 'unsupported_format' })
  })
})
