/**
 * "Nothing left out" checks. The lists come from the running server
 * (GET /capabilities), the installed Mermaid and the source code, never from
 * a hand-written list, so a new type, field, warning or error shows up here.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { ALIAS_NAMES, TYPE_NAMES, listAliasFiles, listTypeFiles, type Shot } from './cases.js'
import type { ShotResult } from './render.js'

export interface CoverageItem {
  title: string
  ok: boolean
  detail: string
}

interface Capabilities {
  request_fields: Record<string, { accepted?: string[]; min?: number; max?: number; default?: unknown; accepted_keys?: string[]; locked_keys?: string[]; layout?: { accepted: string[] }; elk?: Record<string, { type: string; accepted?: string[] }> }>
  warnings: Array<{ code: string }>
  versions: Record<string, string | null>
}

/** Diagram ids that Mermaid detects (from its bundle), plus ZenUML (added by mermaid-cli). */
export function installedDiagramIds(): string[] {
  const bundle = readFileSync(join(process.cwd(), 'node_modules/mermaid/dist/mermaid.esm.mjs'), 'utf8')
  const ids = [...bundle.matchAll(/^var id\d* = "([^"]+)";$/gm)].map((m) => m[1])
  return [...new Set([...ids, 'zenuml'])]
}

function installedMermaidVersion(): string {
  const pkg = JSON.parse(readFileSync(join(process.cwd(), 'node_modules/mermaid/package.json'), 'utf8')) as { version: string }
  return pkg.version
}

/** Error types the API can return, read from the source (RenderErrorType). */
export function sourceErrorTypes(): string[] {
  const src = readFileSync(join(process.cwd(), 'src/renderer/mermaidRendererAdapter.ts'), 'utf8')
  const union = /export type RenderErrorType =([\s\S]*?)\n\n/.exec(src)?.[1] ?? ''
  return [...union.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])
}

function item(title: string, missing: string[], total: number, extra = ''): CoverageItem {
  const ok = missing.length === 0
  const detail = ok ? `${total} / ${total} すべて${extra}` : `足りない：${missing.join('、')}`
  return { title, ok, detail }
}

function diagramItem(): CoverageItem {
  const covered = new Set([...Object.keys(TYPE_NAMES), ...Object.keys(ALIAS_NAMES)])
  const installed = installedDiagramIds()
  const missing = installed.filter((id) => !covered.has(id))
  const files = new Set([...listTypeFiles(), ...listAliasFiles()])
  const noFile = [...covered].filter((id) => !files.has(id)).map((id) => `${id}（見本が無い）`)
  return item('図の種類（入っている Mermaid が知っている種類）', [...missing, ...noFile], installed.length)
}

function versionItem(caps: Capabilities): CoverageItem {
  const local = installedMermaidVersion()
  const server = caps.versions.mermaid
  return {
    title: 'Mermaid の版（種類の一覧を読んだ版 ＝ サーバーの版）',
    ok: local === server,
    detail: `一覧 ${local} ／ サーバー ${server}`
  }
}

/** Every request field, every accepted value and every config key used by some shot. */
function fieldItem(caps: Capabilities, shots: Shot[]): CoverageItem {
  const bodies = shots.map(bodyOf)
  const has = (pred: (b: Record<string, any>) => boolean) => bodies.some((b) => pred(b))
  const missing: string[] = []
  let total = 0
  const need = (name: string, pred: (b: Record<string, any>) => boolean) => {
    total += 1
    if (!has(pred)) missing.push(name)
  }
  const fields = caps.request_fields
  for (const name of Object.keys(fields)) need(name, (b) => b[name] !== undefined)
  for (const value of fields.format?.accepted ?? []) need(`format=${value}`, (b) => b.format === value)
  for (let s = fields.scale?.min ?? 1; s <= (fields.scale?.max ?? 0); s += 1) need(`scale=${s}`, (b) => b.scale === s)
  need('background_color=transparent', (b) => b.background_color === 'transparent')
  need('background_color=#RRGGBB', (b) => /^#[0-9A-Fa-f]{6}$/.test(String(b.background_color ?? '')))
  need('hide_title=true', (b) => b.hide_title === true)
  const config = fields.mermaid_config
  for (const key of config?.accepted_keys ?? []) need(`mermaid_config.${key}`, (b) => b.mermaid_config?.[key] !== undefined)
  for (const key of config?.locked_keys ?? []) need(`mermaid_config.${key}（変えられない）`, (b) => b.mermaid_config?.[key] !== undefined)
  for (const value of config?.layout?.accepted ?? []) need(`layout=${value}`, (b) => b.mermaid_config?.layout === value)
  for (const [key, spec] of Object.entries(config?.elk ?? {})) {
    if (spec.accepted) {
      for (const value of spec.accepted) need(`elk.${key}=${value}`, (b) => b.mermaid_config?.elk?.[key] === value)
    } else {
      need(`elk.${key}`, (b) => b.mermaid_config?.elk?.[key] !== undefined)
    }
  }
  const postDefaults = (fields.post_process?.default ?? {}) as Record<string, unknown>
  for (const key of Object.keys(postDefaults)) need(`post_process.${key}`, (b) => b.post_process?.[key] !== undefined)
  return item('リクエストの指定（項目・受け付ける値・設定のキー）', missing, total, '使った')
}

function warningItem(caps: Capabilities, results: ShotResult[]): CoverageItem {
  const seen = new Set(results.flatMap((r) => r.warnings.map((w) => w.code)))
  const codes = caps.warnings.map((w) => w.code)
  return item('警告の種類（実際に返ってきた）', codes.filter((c) => !seen.has(c)), codes.length)
}

function errorItem(results: ShotResult[]): CoverageItem {
  const seen = new Set(results.map((r) => String(r.errorBody?.error_type ?? '')).filter(Boolean))
  const types = sourceErrorTypes()
  return item('失敗の種類（実際に返ってきた）', types.filter((t) => !seen.has(t)), types.length)
}

function bodyOf(shot: Shot): Record<string, any> {
  if (!shot.rawBody) return shot.body
  try {
    return JSON.parse(shot.rawBody) as Record<string, any>
  } catch {
    return {}
  }
}

export function checkCoverage(caps: Capabilities, shots: Shot[], results: ShotResult[]): CoverageItem[] {
  return [
    diagramItem(),
    versionItem(caps),
    fieldItem(caps, shots),
    warningItem(caps, results),
    errorItem(results)
  ]
}
