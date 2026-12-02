import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import type { DeclaredFont } from './declaredFonts.js'

/**
 * Keeps the list of fonts installed on the server (read once at startup with
 * `fc-list : family`, run directly without a shell and without user input)
 * and tells which requested fonts are missing.
 */

const execFileAsync = promisify(execFile)
const FC_LIST_TIMEOUT_MS = 5000

/** CSS generic families and keywords: always available, never reported. */
const GENERIC_FAMILIES = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer'
])

let installedDisplayNames: string[] = []
let installedLowerCase = new Set<string>()

export async function loadInstalledFontFamilies(): Promise<void> {
  try {
    const { stdout } = await execFileAsync('fc-list', [':', 'family'], {
      timeout: FC_LIST_TIMEOUT_MS,
      maxBuffer: 4 * 1024 * 1024
    })
    setInstalledFontFamilies(parseFcList(stdout))
  } catch {
    // fc-list is not available: keep the list empty and skip the check.
    setInstalledFontFamilies([])
  }
}

/** For tests and for loadInstalledFontFamilies. */
export function setInstalledFontFamilies(families: readonly string[]): void {
  installedDisplayNames = [...new Set(families)].sort((a, b) => a.localeCompare(b))
  installedLowerCase = new Set(installedDisplayNames.map((family) => family.toLowerCase()))
}

export function listInstalledFontFamilies(): string[] {
  return [...installedDisplayNames]
}

export function findMissingFontFamilies(declared: readonly DeclaredFont[]): DeclaredFont[] {
  if (installedLowerCase.size === 0) return []
  return declared.filter((font) => {
    const lower = font.family.toLowerCase()
    return !GENERIC_FAMILIES.has(lower) && !installedLowerCase.has(lower)
  })
}

export function parseFcList(stdout: string): string[] {
  const families: string[] = []
  for (const line of stdout.split(/\r?\n/)) {
    // One font per line; localized names of the same family are comma separated.
    for (const name of line.split(',')) {
      const trimmed = name.replace(/\\-/g, '-').trim()
      if (trimmed !== '') families.push(trimmed)
    }
  }
  return families
}
