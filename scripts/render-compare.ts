/**
 * Render comparison: protects "what must not change" between two servers.
 *
 *   Save the baseline (read-only requests to the baseline server):
 *     RENDER_COMPARE_BASELINE_URL=http://localhost:3103 npx tsx scripts/render-compare.ts baseline
 *
 *   Compare a candidate server with the saved baseline:
 *     RENDER_COMPARE_CANDIDATE_URL=http://localhost:3102 npx tsx scripts/render-compare.ts compare
 *
 * Server addresses are passed only through environment variables (never commit them).
 * Images are written under tmp/render-compare/ (ignored by Git) so they can be viewed.
 * Exits with code 1 when any case fails.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  ImageInspector,
  readLabelBoxes,
  readPngSize,
  readSvgViewBox
} from '../test/helpers/imageInspect.js'

const FIXTURE_DIR = join(process.cwd(), 'test/fixtures/render-compare')
const OUT_DIR = join(process.cwd(), 'tmp/render-compare')
const BASELINE_DIR = join(OUT_DIR, 'baseline')
const CANDIDATE_DIR = join(OUT_DIR, 'candidate')

const SIZE_TOLERANCE_PX = 1
const PIXEL_DIFF_MAX_RATIO = 0.005
const PNG_WIDTH_TOLERANCE_PX = 4
const DEFAULT_MAX_PNG_PIXELS = 12_000_000

interface CaseDef {
  name: string
  file: string
  checks: Array<'icon' | 'transparent'>
}

interface Rendered {
  status: number
  headers: Headers
  body: Buffer
}

async function main(): Promise<void> {
  const mode = process.argv[2]
  const cases = await loadCases()
  if (mode === 'baseline') {
    await saveBaseline(requireEnv('RENDER_COMPARE_BASELINE_URL'), cases)
    return
  }
  if (mode === 'compare') {
    const failures = await compare(requireEnv('RENDER_COMPARE_CANDIDATE_URL'), cases)
    process.exitCode = failures > 0 ? 1 : 0
    return
  }
  console.error('usage: render-compare.ts baseline|compare')
  process.exitCode = 2
}

async function saveBaseline(baseUrl: string, cases: CaseDef[]): Promise<void> {
  await mkdir(BASELINE_DIR, { recursive: true })
  for (const c of cases) {
    const code = await readFile(join(FIXTURE_DIR, c.file), 'utf8')
    for (const format of ['svg', 'png'] as const) {
      const res = await render(baseUrl, code, format)
      if (res.status !== 200) {
        throw new Error(`${c.name} ${format}: baseline returned ${res.status}`)
      }
      await writeFile(join(BASELINE_DIR, `${c.name}.${format}`), res.body)
    }
    console.log(`saved ${c.name}`)
  }
}

async function compare(baseUrl: string, cases: CaseDef[]): Promise<number> {
  await mkdir(CANDIDATE_DIR, { recursive: true })
  const maxPixels = await readMaxPngPixels(baseUrl)
  const inspector = await ImageInspector.launch()
  let failures = 0
  try {
    for (const c of cases) {
      const reasons = await compareCase(baseUrl, c, inspector, maxPixels)
      if (reasons.length === 0) {
        console.log(`PASS ${c.name}`)
      } else {
        failures += 1
        console.log(`FAIL ${c.name}`)
        for (const reason of reasons) console.log(`  - ${reason}`)
      }
    }
  } finally {
    await inspector.close()
  }
  console.log(failures === 0 ? 'all cases passed' : `${failures} case(s) failed`)
  return failures
}

async function compareCase(
  baseUrl: string,
  c: CaseDef,
  inspector: ImageInspector,
  maxPixels: number
): Promise<string[]> {
  const reasons: string[] = []
  const code = await readFile(join(FIXTURE_DIR, c.file), 'utf8')
  const baselineSvg = await readFile(join(BASELINE_DIR, `${c.name}.svg`), 'utf8')

  // Compatibility: SVG must stay the same.
  const svgRes = await render(baseUrl, code, 'svg')
  if (svgRes.status !== 200) return [`svg returned ${svgRes.status}`]
  const candidateSvg = svgRes.body.toString('utf8')
  await writeFile(join(CANDIDATE_DIR, `${c.name}.svg`), candidateSvg)

  const vbBase = readSvgViewBox(baselineSvg)
  const vbCand = readSvgViewBox(candidateSvg)
  if (
    Math.abs(vbBase.width - vbCand.width) > SIZE_TOLERANCE_PX ||
    Math.abs(vbBase.height - vbCand.height) > SIZE_TOLERANCE_PX
  ) {
    reasons.push(
      `viewBox differs: baseline ${fmt(vbBase)} candidate ${fmt(vbCand)}`
    )
  }

  // 0x0 boxes (empty edge labels) are invisible; newer Mermaid omits them.
  const boxesBase = readLabelBoxes(baselineSvg).filter(isVisibleBox)
  const boxesCand = readLabelBoxes(candidateSvg).filter(isVisibleBox)
  if (boxesBase.length !== boxesCand.length) {
    reasons.push(`label box count differs: ${boxesBase.length} vs ${boxesCand.length}`)
  } else {
    boxesBase.forEach((box, i) => {
      const other = boxesCand[i]
      if (
        Math.abs(box.width - other.width) > SIZE_TOLERANCE_PX ||
        Math.abs(box.height - other.height) > SIZE_TOLERANCE_PX
      ) {
        reasons.push(`label box #${i} differs: ${fmt(box)} vs ${fmt(other)}`)
      }
    })
  }

  const size = {
    width: Math.max(vbBase.width, vbCand.width),
    height: Math.max(vbBase.height, vbCand.height)
  }
  const rasterBase = await inspector.rasterizeSvg(baselineSvg, size)
  const rasterCand = await inspector.rasterizeSvg(candidateSvg, size)
  await writeFile(join(BASELINE_DIR, `${c.name}.svg-1x.png`), rasterBase)
  await writeFile(join(CANDIDATE_DIR, `${c.name}.svg-1x.png`), rasterCand)
  const diff = await inspector.diffPngs(rasterBase, rasterCand)
  const pct = (diff.ratio * 100).toFixed(3)
  console.log(`  ${c.name}: SVG pixel diff ${pct}% (${diff.differing}/${diff.total})`)
  if (diff.ratio > PIXEL_DIFF_MAX_RATIO) {
    reasons.push(`SVG pixel diff ${pct}% exceeds ${PIXEL_DIFF_MAX_RATIO * 100}%`)
  }

  if (c.checks.includes('icon')) {
    const imgBase = (baselineSvg.match(/<img\b/g) ?? []).length
    const imgCand = (candidateSvg.match(/<img\b/g) ?? []).length
    if (imgCand === 0 || imgCand !== imgBase) {
      reasons.push(`<img> count: baseline ${imgBase} candidate ${imgCand}`)
    }
  }

  // New rules (A3/A4): PNG is not shrunk and stays within the pixel limit.
  const pngRes = await render(baseUrl, code, 'png')
  if (pngRes.status !== 200) return [...reasons, `png returned ${pngRes.status}`]
  await writeFile(join(CANDIDATE_DIR, `${c.name}.png`), pngRes.body)
  const png = readPngSize(pngRes.body)
  const diagramWidth = Number(pngRes.headers.get('x-diagram-width'))
  const scale = Number(pngRes.headers.get('x-image-scale'))
  if (!Number.isFinite(diagramWidth) || !Number.isFinite(scale) || scale <= 0) {
    reasons.push('PNG response lacks X-Diagram-Width / X-Image-Scale')
  } else if (Math.abs(png.width - diagramWidth * scale) > PNG_WIDTH_TOLERANCE_PX) {
    reasons.push(
      `PNG width ${png.width} != X-Diagram-Width ${diagramWidth} x scale ${scale}`
    )
  }
  if (png.width * png.height > maxPixels) {
    reasons.push(`PNG ${png.width}x${png.height} exceeds ${maxPixels} pixels`)
  }

  if (c.checks.includes('transparent')) {
    const corners = await inspector.cornerPixels(pngRes.body)
    if (corners.some((px) => px.a !== 0)) {
      reasons.push(`PNG corners are not transparent: ${JSON.stringify(corners)}`)
    }
  }

  return reasons
}

async function render(baseUrl: string, code: string, format: 'svg' | 'png'): Promise<Rendered> {
  const res = await fetch(`${baseUrl}/render`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, format })
  })
  return { status: res.status, headers: res.headers, body: Buffer.from(await res.arrayBuffer()) }
}

async function readMaxPngPixels(baseUrl: string): Promise<number> {
  try {
    const res = await fetch(`${baseUrl}/capabilities`)
    if (res.ok) {
      const body = (await res.json()) as { limits?: { max_png_pixels?: number } }
      if (typeof body.limits?.max_png_pixels === 'number') return body.limits.max_png_pixels
    }
  } catch {
    // fall through to the default
  }
  return DEFAULT_MAX_PNG_PIXELS
}

async function loadCases(): Promise<CaseDef[]> {
  const raw = JSON.parse(await readFile(join(FIXTURE_DIR, 'cases.json'), 'utf8')) as {
    cases: CaseDef[]
  }
  return raw.cases
}

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`${name} is required`)
    process.exit(2)
  }
  return value.replace(/\/+$/, '')
}

function isVisibleBox(box: { width: number; height: number }): boolean {
  return box.width > 0 || box.height > 0
}

function fmt(size: { width: number; height: number }): string {
  return `${size.width}x${size.height}`
}

await main()
