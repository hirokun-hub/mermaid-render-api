import { WarningCode, type Warning } from '../utils/warnings.js'

/**
 * Turns collected warnings into the X-Render-Warnings header value:
 * an ASCII-only JSON array of {code, field, message, hint, value?}.
 */

const MAX_ENTRIES = 10
const MAX_BYTES = 4096
const MAX_VALUE_LENGTH = 64
// C0/C1 control characters and the JavaScript line/paragraph separators.
const CONTROL_CHARACTERS = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]', 'g')
const NON_ASCII = new RegExp('[\\u007f-\\uffff]', 'g')

interface HeaderEntry {
  code: string
  field: string
  message: string
  hint: string
  value?: string
}

interface Describer {
  field: (detail: Record<string, unknown>) => string
  message: string
  hint: string
  value?: (detail: Record<string, unknown>) => string | undefined
}

const asText = (value: unknown): string =>
  typeof value === 'string' ? value : value === undefined ? '' : String(value)

/** Order: warnings that change how the output should be read come first. */
const ORDER: readonly WarningCode[] = [
  WarningCode.PngScaleReduced,
  WarningCode.OptionIgnoredInCliMode,
  WarningCode.HideTitleUnsupportedFormat,
  WarningCode.HideTitleNoEffect,
  WarningCode.FontNotInstalled,
  WarningCode.LockedSettingOverrideIgnored,
  WarningCode.ThemeCssRejected,
  WarningCode.PrototypePollutionAttempt,
  WarningCode.SvgOnlyOptionInPng,
  WarningCode.ScaleIgnoredForSvg,
  WarningCode.UnknownKey
]

const DESCRIBERS: Record<WarningCode, Describer> = {
  [WarningCode.PngScaleReduced]: {
    field: () => 'scale',
    message: 'The PNG would exceed the pixel limit, so a smaller scale was used.',
    hint: 'Use the image as is, request a smaller scale, split the diagram, or use format svg.',
    value: (d) => `${asText(d.requested)}->${asText(d.applied)}`
  },
  [WarningCode.OptionIgnoredInCliMode]: {
    field: (d) => asText(d.field),
    message: 'This option is not supported when the server runs in CLI mode, so it was ignored.',
    hint: 'Write the setting in the diagram front matter, or use a server in the default mode.'
  },
  [WarningCode.HideTitleUnsupportedFormat]: {
    field: () => 'hide_title',
    message: 'The front matter is written in a form hide_title cannot edit safely, so the title was kept.',
    hint: 'Write the title on its own line as `title: ...` in the front matter, or remove it from the code.'
  },
  [WarningCode.HideTitleNoEffect]: {
    field: () => 'hide_title',
    message: 'hide_title was set but the front matter has no top-level title.',
    hint: 'Remove hide_title, or add `title:` to the front matter if a title was expected.'
  },
  [WarningCode.FontNotInstalled]: {
    field: (d) => asText(d.field),
    message: 'The font is not installed on the server, so a fallback font is used.',
    hint: 'Use one of the fonts listed in GET /capabilities (fonts).',
    value: (d) => asText(d.family)
  },
  [WarningCode.LockedSettingOverrideIgnored]: {
    field: (d) => asText(d.key),
    message: 'This setting is fixed by the server for safety and cannot be changed.',
    hint: 'Remove this setting from the request.'
  },
  [WarningCode.ThemeCssRejected]: {
    field: (d) => asText(d.field) || 'mermaid_config.themeCSS',
    message: 'themeCSS contains a forbidden pattern.',
    hint: 'Remove the forbidden pattern from themeCSS.',
    value: (d) => (d.pattern === undefined ? undefined : asText(d.pattern))
  },
  [WarningCode.PrototypePollutionAttempt]: {
    field: (d) => asText(d.key),
    message: 'A dangerous key was removed.',
    hint: 'Do not send keys such as __proto__, constructor or prototype.'
  },
  [WarningCode.SvgOnlyOptionInPng]: {
    field: (d) => asText(d.option),
    message: 'This option only applies to SVG and was ignored for PNG.',
    hint: 'Remove it for PNG requests, or request format svg.'
  },
  [WarningCode.ScaleIgnoredForSvg]: {
    field: () => 'scale',
    message: 'scale only applies to PNG and was ignored for SVG.',
    hint: 'Remove scale for SVG requests, or request format png.'
  },
  [WarningCode.UnknownKey]: {
    field: (d) => asText(d.key),
    message: 'Unknown setting was ignored.',
    hint: 'Check the field name; supported fields are listed in GET /capabilities.'
  }
}

export function formatWarningsHeader(warnings: readonly Warning[]): string {
  const entries = sortWarnings(warnings).map(toEntry)
  const all = encode(entries)
  if (entries.length <= MAX_ENTRIES && Buffer.byteLength(all) <= MAX_BYTES) {
    return all
  }

  for (let kept = Math.min(entries.length, MAX_ENTRIES - 1); kept >= 0; kept -= 1) {
    const candidate = encode([
      ...entries.slice(0, kept),
      truncationEntry(entries.length - kept)
    ])
    if (Buffer.byteLength(candidate) <= MAX_BYTES) return candidate
  }
  return encode([truncationEntry(entries.length)])
}

function sortWarnings(warnings: readonly Warning[]): Warning[] {
  // Array.prototype.sort is stable: same codes keep the order they were collected in.
  return [...warnings].sort((a, b) => rank(a.code) - rank(b.code))
}

function rank(code: WarningCode): number {
  const index = ORDER.indexOf(code)
  return index === -1 ? ORDER.length : index
}

function toEntry(warning: Warning): HeaderEntry {
  const describer = DESCRIBERS[warning.code]
  const entry: HeaderEntry = {
    code: warning.code,
    field: sanitize(describer.field(warning.detail)),
    message: describer.message,
    hint: describer.hint
  }
  const value = describer.value?.(warning.detail)
  if (value !== undefined) entry.value = sanitize(value)
  return entry
}

function truncationEntry(omitted: number): HeaderEntry {
  return {
    code: 'warnings_truncated',
    field: '',
    message: 'Some warnings were omitted to keep the header small.',
    hint: 'Fix the warnings above and send the request again to see the rest.',
    value: String(omitted)
  }
}

/** Removes control characters and cuts user-supplied values to 64 characters. */
function sanitize(value: string): string {
  const cleaned = value.replace(CONTROL_CHARACTERS, '')
  return Array.from(cleaned).slice(0, MAX_VALUE_LENGTH).join('')
}

/** JSON with every non-ASCII character escaped, so the header is plain ASCII. */
function encode(entries: HeaderEntry[]): string {
  return JSON.stringify(entries).replace(
    NON_ASCII,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
  )
}
