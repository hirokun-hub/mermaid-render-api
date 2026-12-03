/**
 * Render catalog: draws every diagram type and every option, and makes a
 * 16:9 PDF to check the real look by eye after each phase.
 *
 *   RENDER_CATALOG_URL=http://localhost:3102 \
 *   RENDER_CATALOG_CLI_URL=...        (a server with RENDERER_MODE=cli) \
 *   RENDER_CATALOG_LIMITS_URL=...     (RATE_LIMIT_MAX_INFLIGHT=1, for 429) \
 *   RENDER_CATALOG_QUEUE_URL=...      (BROWSER_POOL_SIZE=1 POOL_QUEUE_MAX=1, for 503) \
 *   RENDER_CATALOG_BASELINE_URL=...   (optional: the previous version, for section I) \
 *   RENDER_CATALOG_LABEL="Phase 1"    npx tsx scripts/render-catalog.ts
 *
 * A full pass needs the CLI, LIMITS and QUEUE servers. Without them their cases are not
 * run, so the coverage check reports one warning (option_ignored_in_cli_mode) and two
 * errors (rate_limited, service_unavailable) as missing and the run exits with 1: with
 * the main server alone the PDF is a partial check. Only BASELINE can be left out.
 *
 * Run it where the fonts are the same as the server (for example inside the
 * test image), so the SVG pictures look as they do for users of the server.
 * Server addresses are passed only through environment variables (never commit them).
 * Output: tmp/render-catalog/<date>_<label>/ (ignored by Git). Exits with 1 when an
 * automatic check, the coverage check or the page overflow check fails.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import puppeteer from 'puppeteer'

import { ImageInspector, readSvgViewBox } from '../test/helpers/imageInspect.js'
import { buildSlideDefs, type ImageSlide, type ServerKey, type Shot, type SlideDef, type TableSlide } from './render-catalog/cases.js'
import { checkCoverage } from './render-catalog/coverage.js'
import { ShotRunner, type ShotResult } from './render-catalog/render.js'
import {
  buildHtml,
  panelFromResult,
  type BuiltImageSlide,
  type BuiltTableSlide,
  type Failure
} from './render-catalog/slides.js'

/** Same rule as scripts/render-compare.ts: compat samples may differ by at most 0.5% of pixels. */
const PIXEL_DIFF_MAX_RATIO = 0.005
const PIXEL_TOLERANCE = 8

const startedAt = Date.now()

async function main(): Promise<void> {
  const servers: Partial<Record<ServerKey, string>> = {
    main: requireEnv('RENDER_CATALOG_URL'),
    cli: process.env.RENDER_CATALOG_CLI_URL,
    baseline: process.env.RENDER_CATALOG_BASELINE_URL,
    limits: process.env.RENDER_CATALOG_LIMITS_URL,
    queue: process.env.RENDER_CATALOG_QUEUE_URL
  }
  warnAboutServersNotGiven(servers)
  const label = process.env.RENDER_CATALOG_LABEL ?? 'チェック'
  // Local date (set TZ when the container runs in UTC).
  const date = new Date().toLocaleDateString('sv-SE')
  const outDir = join(process.cwd(), 'tmp/render-catalog', `${date}_${label.replace(/\s+/g, '')}`)
  const imageDir = join(outDir, 'images')
  await mkdir(imageDir, { recursive: true })

  const caps = (await (await fetch(`${servers.main}/capabilities`)).json()) as any
  const inspector = await ImageInspector.launch()
  const runner = new ShotRunner(servers, inspector, imageDir, caps.limits.max_png_pixels)
  const defs = buildSlideDefs({
    withBaseline: Boolean(servers.baseline),
    withCli: Boolean(servers.cli),
    withLimits: Boolean(servers.limits && servers.queue)
  })

  const built: Array<BuiltImageSlide | BuiltTableSlide> = []
  const allResults: ShotResult[] = []
  const allShots: Shot[] = []
  const failures: Failure[] = []
  try {
    for (const def of defs) {
      process.stdout.write(`${def.id} `)
      const slide = def.kind === 'images' ? await buildImageSlide(def, runner, inspector) : await buildTableSlide(def, runner)
      built.push(slide.built)
      allResults.push(...slide.results)
      allShots.push(...slide.results.map((r) => r.shot))
      failures.push(...slide.failures)
    }
  } finally {
    await inspector.close()
  }
  process.stdout.write('\n')

  const coverage = checkCoverage(caps, allShots, allResults)
  const html = buildHtml({
    cover: {
      label,
      date,
      versions: `Mermaid ${caps.versions.mermaid}・mermaid-cli ${caps.versions.mermaid_cli}・ELK ${caps.versions.layout_elk}`,
      servers: serversText(servers)
    },
    coverage,
    failures,
    slides: built
  })
  const htmlPath = join(outDir, 'slides.html')
  await writeFile(htmlPath, html)
  const pdfPath = join(outDir, `描画チェック_${label.replace(/\s+/g, '')}_${date.replace(/-/g, '')}.pdf`)
  const overflow = await printPdf(htmlPath, pdfPath)

  const totalChecks = allResults.reduce((n, r) => n + r.autoChecks.length, 0)
  console.log(`pages: ${html.split('<section class="slide').length - 1}, renders: ${allResults.length}, auto checks: ${totalChecks}, failures: ${failures.length}, seconds: ${Math.round((Date.now() - startedAt) / 1000)}`)
  for (const c of coverage) console.log(`${c.ok ? 'OK ' : 'NG '} ${c.title}: ${c.detail}`)
  for (const f of failures) console.log(`FAIL ${f.id} ${f.where}: ${f.label}`)
  if (overflow.length > 0) console.log(`OVERFLOW pages: ${overflow.join(', ')}`)
  console.log(`PDF: ${pdfPath}`)
  const coverageOk = coverage.every((c) => c.ok)
  process.exitCode = failures.length === 0 && coverageOk && overflow.length === 0 ? 0 : 1
}

async function buildImageSlide(def: ImageSlide, runner: ShotRunner, inspector: ImageInspector) {
  const results: ShotResult[] = []
  const usable = def.shots.filter((s) => runner.hasServer(s.server ?? 'main'))
  for (const shot of usable) results.push(await runner.run(shot))
  const panels = results.map((r) => panelFromResult(r))
  if (def.compare && results.length === 2) panels.push(await comparePanel(results, runner, inspector, def.compare === 'changed'))
  const failures = results.flatMap((r) =>
    r.autoChecks.filter((c) => !c.ok).map((c) => ({ id: def.id, where: r.shot.label, label: c.label }))
  )
  const diffPanel = def.compare ? panels[2] : undefined
  if (diffPanel?.failed) failures.push({ id: def.id, where: '違う画素', label: diffPanel.caption.join(' ') })
  return { built: { def, panels } as BuiltImageSlide, results, failures }
}

/** Third panel of a comparison slide: where the two SVGs differ, at 1x. */
async function comparePanel(results: ShotResult[], runner: ShotRunner, inspector: ImageInspector, onlyShow: boolean) {
  const [a, b] = results
  if (!a.image || !b.image) {
    return { label: '違う画素（赤）', caption: ['比べられない（描けなかった）'], failed: true }
  }
  const svgA = a.image.toString('utf8')
  const svgB = b.image.toString('utf8')
  // Both at the previous version's size, as scripts/render-compare.ts does.
  let size: { width: number; height: number }
  try {
    size = readSvgViewBox(svgA)
  } catch {
    return { label: '違う画素（赤）', caption: ['比べられない（SVG に viewBox が無い）'], failed: !onlyShow }
  }
  const rasterA = await inspector.rasterizeSvg(svgA, size)
  const rasterB = await inspector.rasterizeSvg(svgB, size)
  const diff = await inspector.diffPngs(rasterA, rasterB, PIXEL_TOLERANCE)
  const mask = await inspector.diffMask(rasterA, rasterB, PIXEL_TOLERANCE)
  if (onlyShow) {
    return {
      label: '変わった所（赤）',
      image: await runner.save(mask, 'png'),
      caption: [`変わった画素 ${(diff.ratio * 100).toFixed(1)}%`],
      failed: false
    }
  }
  const ok = diff.ratio <= PIXEL_DIFF_MAX_RATIO
  return {
    label: '違う画素（赤）',
    image: await runner.save(mask, 'png'),
    caption: [`違い ${(diff.ratio * 100).toFixed(3)}%（基準 0.5%）${ok ? '✓' : '×'}`],
    failed: !ok
  }
}

async function buildTableSlide(def: TableSlide, runner: ShotRunner) {
  const results: ShotResult[] = []
  for (const row of def.rows) results.push(await runner.run(row.shot, row.concurrent ?? 1))
  const failures = results.flatMap((r, i) =>
    r.autoChecks.filter((c) => !c.ok).map((c) => ({ id: `${def.id} 行${i + 1}`, where: def.rows[i].label, label: c.label }))
  )
  return { built: { def, results } as BuiltTableSlide, results, failures }
}

/** Prints the HTML to PDF and returns the page numbers whose content overflows. */
async function printPdf(htmlPath: string, pdfPath: string): Promise<number[]> {
  const browser = await puppeteer.launch({ headless: 'shell', args: ['--disable-gpu', '--font-render-hinting=none'] })
  try {
    const page = await browser.newPage()
    await page.goto(`file://${htmlPath}`, { waitUntil: 'load' })
    await page.evaluate('document.fonts.ready')
    const overflow = (await page.evaluate(
      `[...document.querySelectorAll('.slide')].map((s, i) => ({ page: i + 1, over: s.scrollHeight - s.clientHeight, overH: s.scrollWidth - s.clientWidth })).filter((x) => x.over > 0 || x.overH > 0).map((x) => x.page)`
    )) as number[]
    await page.pdf({ path: pdfPath, width: '960px', height: '540px', printBackground: true, preferCSSPageSize: true })
    return overflow
  } finally {
    await browser.close()
  }
}

/** Says before the run that the coverage check cannot pass, instead of only failing at the end. */
function warnAboutServersNotGiven(servers: Partial<Record<ServerKey, string>>): void {
  const notGiven: string[] = []
  if (!servers.cli) notGiven.push('RENDER_CATALOG_CLI_URL (warning option_ignored_in_cli_mode)')
  if (!servers.limits || !servers.queue) {
    notGiven.push('RENDER_CATALOG_LIMITS_URL and RENDER_CATALOG_QUEUE_URL (errors rate_limited, service_unavailable)')
  }
  if (notGiven.length === 0) return
  console.warn(
    `Partial check: not given ${notGiven.join('; ')}. Their cases are not run, ` +
      'so the coverage check will report them as missing and the run will exit with 1.'
  )
}

function serversText(servers: Partial<Record<ServerKey, string>>): string {
  const parts = ['標準の方式']
  if (servers.cli) parts.push('CLI 方式')
  if (servers.baseline) parts.push('前の版')
  if (servers.limits) parts.push('上限を小さくした試験用')
  return `使ったサーバー：${parts.join('・')}`
}

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is required`)
  return value.replace(/\/+$/, '')
}

void main()
