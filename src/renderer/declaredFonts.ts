/**
 * Collects the font family names a request asks for, from the request's
 * mermaid_config and from the diagram code (front matter, %%{init}%%,
 * style / classDef statements and HTML labels).
 */

export interface DeclaredFont {
  family: string
  field: string
}

interface CollectInput {
  mermaidConfig?: unknown
  code: string
}

const CONFIG_FIELD = 'mermaid_config.themeVariables.fontFamily'
const CODE_FIELD = 'code'

/**
 * fontFamily: <value>   (YAML / JSON, key may be quoted)
 * font-family: <value>  (CSS)
 */
const DECLARATION = /(["']?)fontFamily\1\s*:\s*([^\n}]*)|font-family\s*:\s*([^;\n}>]*)/gi

export function collectDeclaredFontFamilies(input: CollectInput): DeclaredFont[] {
  const found: DeclaredFont[] = []
  const seen = new Set<string>()
  const push = (family: string, field: string) => {
    const key = `${field}\u0000${family.toLowerCase()}`
    if (seen.has(key)) return
    seen.add(key)
    found.push({ family, field })
  }

  const configFamily = readConfigFontFamily(input.mermaidConfig)
  if (configFamily !== undefined) {
    for (const family of splitFamilies(configFamily)) push(family, CONFIG_FIELD)
  }

  const code = decodeEntities(input.code)
  for (const match of code.matchAll(DECLARATION)) {
    const raw = match[2] !== undefined ? unquoteWhole(match[2]) : (match[3] ?? '')
    for (const family of splitFamilies(raw)) push(family, CODE_FIELD)
  }

  return found
}

function readConfigFontFamily(config: unknown): string | undefined {
  if (!isRecord(config)) return undefined
  const themeVariables = config.themeVariables
  if (!isRecord(themeVariables)) return undefined
  return typeof themeVariables.fontFamily === 'string' ? themeVariables.fontFamily : undefined
}

/** Splits a CSS font-family list. Stops at the first part that is not a font name. */
function splitFamilies(value: string): string[] {
  const families: string[] = []
  for (const rawPart of value.split(',')) {
    let part = rawPart.trim().replace(/\s*!important\s*$/i, '')
    // A ':' means the next declaration started (mermaid style uses ',' between declarations).
    if (part.includes(':')) break
    const quoted = /^(["'])(.*?)\1/.exec(part)
    if (quoted) {
      part = quoted[2]
    } else {
      // A stray quote is the end of an enclosing attribute or string.
      part = part.split(/["'`]/)[0]
    }
    part = part.replace(/\s+#.*$/, '').trim()
    if (part !== '') families.push(part)
  }
  return families
}

function unquoteWhole(value: string): string {
  const trimmed = value.trim()
  const quoted = /^(["'])([\s\S]*)\1$/.exec(trimmed)
  return quoted ? quoted[2] : trimmed.replace(/\s+#.*$/, '')
}

function decodeEntities(code: string): string {
  return code
    .replace(/&quot;/gi, '"')
    .replace(/&#0*34;/g, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
