/**
 * Removes the top-level `title` from a diagram's front matter, looking only at
 * the shape of the lines. No YAML parser is used on purpose: no new dependency,
 * and the server never parses user YAML (crafted YAML can make parsers run for
 * a long time outside the browser's render timeout).
 *
 * Only these forms are edited:
 *   title: plain text            (plain scalar, may continue on indented lines)
 *   title: "quoted" / 'quoted'   (one-line quoted scalar)
 *   title: |  /  title: >-       (block scalar and its indented lines)
 * with the key written as title, "title" or 'title' at column 0.
 * Anything else is left untouched and reported as unsupported_format.
 */

export type RemoveTitleResult = 'removed' | 'not_found' | 'unsupported_format'

export interface RemoveTitleOutput {
  code: string
  result: RemoveTitleResult
}

interface Line {
  text: string
  eol: string
}

const FENCE = /^---\s*$/
const TITLE_KEY = /^(?:title|"title"|'title')[ \t]*:(?:[ \t]+(.*)|[ \t]*)$/
const SUSPICIOUS_TITLE_KEY = /^\S.*\btitle\b.*:/
const BLOCK_SCALAR = /^[|>][-+0-9]*[ \t]*(?:#.*)?$/
const DOUBLE_QUOTED = /^"(?:[^"\\]|\\.)*"[ \t]*(?:#.*)?$/
const SINGLE_QUOTED = /^'(?:[^']|'')*'[ \t]*(?:#.*)?$/
const PLAIN_FORBIDDEN_FIRST = new Set(['&', '*', '!', '{', '[', '|', '>', '%', '@', '`', '"', "'"])

export function removeFrontmatterTitle(code: string): RemoveTitleOutput {
  const unchanged = (result: RemoveTitleResult): RemoveTitleOutput => ({ code, result })
  const lines = splitLines(code)

  if (lines.length === 0 || !FENCE.test(lines[0].text)) return unchanged('not_found')
  const close = lines.findIndex((line, index) => index > 0 && FENCE.test(line.text))
  // Mermaid only treats it as front matter when a line break follows the closing fence.
  if (close === -1 || lines[close].eol === '') return unchanged('not_found')

  const body = lines.slice(1, close)
  const firstContent = body.find((line) => line.text.trim() !== '' && !line.text.trim().startsWith('#'))
  if (firstContent && /^\s*[{[]/.test(firstContent.text)) return unchanged('unsupported_format')

  const titleIndexes: number[] = []
  for (const [index, line] of body.entries()) {
    if (TITLE_KEY.test(line.text)) {
      titleIndexes.push(index)
    } else if (SUSPICIOUS_TITLE_KEY.test(line.text) && !/^[A-Za-z_][\w-]*\s*:/.test(line.text)) {
      // e.g. "&anchor title: x" or "!!str title: x": a title key we cannot edit safely.
      return unchanged('unsupported_format')
    }
  }
  if (titleIndexes.length === 0) return unchanged('not_found')
  if (titleIndexes.length > 1) return unchanged('unsupported_format')

  const start = titleIndexes[0]
  const value = (TITLE_KEY.exec(body[start].text)?.[1] ?? '').trim()
  if (!isEditableValue(value)) return unchanged('unsupported_format')

  // Remove the title line and the indented lines that belong to it.
  let end = start + 1
  while (end < body.length && belongsToPreviousKey(body, end)) end += 1

  const remaining = [...body.slice(0, start), ...body.slice(end)]
  const hasContent = remaining.some((line) => line.text.trim() !== '')
  const nextLines = hasContent
    ? [lines[0], ...remaining, ...lines.slice(close)]
    : lines.slice(close + 1)

  return { code: joinLines(nextLines), result: 'removed' }
}

function isEditableValue(value: string): boolean {
  if (value === '') return false
  if (BLOCK_SCALAR.test(value)) return true
  if (value.startsWith('"')) return DOUBLE_QUOTED.test(value)
  if (value.startsWith("'")) return SINGLE_QUOTED.test(value)
  return !PLAIN_FORBIDDEN_FIRST.has(value[0])
}

/** Indented lines (and blank lines followed by indented lines) continue the key above. */
function belongsToPreviousKey(body: Line[], index: number): boolean {
  const text = body[index].text
  if (/^[ \t]+\S/.test(text)) return true
  if (text.trim() !== '') return false
  for (let next = index + 1; next < body.length; next += 1) {
    const nextText = body[next].text
    if (nextText.trim() === '') continue
    return /^[ \t]+\S/.test(nextText)
  }
  return false
}

function splitLines(code: string): Line[] {
  const lines: Line[] = []
  const pattern = /([^\r\n]*)(\r\n|\n|\r|$)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(code)) !== null) {
    if (match[0] === '') break
    lines.push({ text: match[1], eol: match[2] })
  }
  return lines
}

function joinLines(lines: Line[]): string {
  return lines.map((line) => line.text + line.eol).join('')
}
