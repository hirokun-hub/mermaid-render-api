/**
 * Builds the 16:9 slide HTML (960x540 px per page). Every slide has an id
 * (A-01) and every point to look at has its own id (A-01-2), so a problem can
 * be pointed at by number. Font sizes follow the slide rules: 18pt heading,
 * 14pt tables, 12pt notes (nothing smaller than 12pt).
 */
import { SECTION_TITLES, type ImageSlide, type TableSlide } from './cases.js'
import type { CoverageItem } from './coverage.js'
import type { ShotResult } from './render.js'

export interface Panel {
  label: string
  image?: string
  error?: string
  caption: string[]
  failed: boolean
}

export interface BuiltImageSlide {
  def: ImageSlide
  panels: Panel[]
}

export interface BuiltTableSlide {
  def: TableSlide
  results: ShotResult[]
}

export interface Failure {
  id: string
  where: string
  label: string
}

export interface CoverInfo {
  label: string
  date: string
  versions: string
  servers: string
}

const esc = (s: unknown) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function panelFromResult(result: ShotResult, label = result.shot.label): Panel {
  const failed = result.autoChecks.some((c) => !c.ok)
  const caption = [result.sizeText || `返事 ${result.status}`]
  const codes = result.warnings.map((w) => (w.value ? `${w.code}（${w.value}）` : w.code))
  if (codes.length > 0) caption.push(`警告：${codes.join('、')}`)
  const bad = result.autoChecks.filter((c) => !c.ok).map((c) => c.label)
  if (bad.length > 0) caption.push(`× ${bad.join('／')}`)
  return {
    label,
    image: result.displayImage,
    error: result.status === 200 ? undefined : `${result.status}：${result.errorSummary ?? ''}`,
    caption,
    failed
  }
}

function checksHtml(id: string, checks: string[]): string {
  return `<ol class="checks">${checks
    .map((c, i) => `<li><span class="cid">${esc(id)}-${i + 1}</span>${esc(c)}</li>`)
    .join('')}</ol>`
}

function header(section: string, title: string): string {
  return `<p class="kicker">${esc(section)}</p><h2>${esc(title)}</h2>`
}

function imageSlideHtml(slide: BuiltImageSlide, page: number): string {
  const { def, panels } = slide
  const columns = def.columns ?? Math.min(panels.length, 3)
  const rows = Math.ceil(panels.length / columns)
  const cells = panels
    .map(
      (p) => `<figure class="panel${p.failed ? ' failed' : ''}">
  <figcaption class="plabel">${esc(p.label)}</figcaption>
  <div class="pimg checker">${p.image ? `<img src="images/${esc(p.image)}">` : `<div class="perr">${esc(p.error ?? '画像なし')}</div>`}</div>
  <div class="pcap">${p.caption.map((c) => `<div>${esc(c)}</div>`).join('')}</div>
</figure>`
    )
    .join('')
  return `<section class="slide" id="${slideAnchor(def.id)}">${sectionAnchor(def)}
${header(SECTION_TITLES[def.section], `${def.id}　${def.title}`)}
<div class="grid" style="grid-template-columns:repeat(${columns},minmax(0,1fr));grid-template-rows:repeat(${rows},minmax(0,1fr))">${cells}</div>
${def.note ? `<p class="note">${esc(def.note)}</p>` : ''}
${checksHtml(def.id, def.checks)}
<a class="pageno" href="#toc">${page}</a>
</section>`
}

function tableSlideHtml(slide: BuiltTableSlide, page: number): string {
  const { def, results } = slide
  const rows = def.rows
    .map((row, i) => {
      const r = results[i]
      const ok = r.autoChecks.every((c) => c.ok)
      const expected = row.shot.expectWarnings ? '200＋警告' : String(row.shot.expectStatus ?? 200)
      const got = r.status === 200 ? r.warnings.map((w) => w.code).join('、') || '（警告なし）' : r.errorSummary ?? ''
      const retry = r.headers['retry-after'] ? `／Retry-After ${r.headers['retry-after']}` : ''
      return `<tr class="${ok ? '' : 'bad'}"><td class="num">${i + 1}</td><td>${esc(row.label)}</td><td>${esc(expected)}</td><td class="num">${ok ? '✓' : '×'} ${r.status}</td><td class="small one">${esc(got + retry)}</td></tr>`
    })
    .join('')
  return `<section class="slide" id="${slideAnchor(def.id)}">${sectionAnchor(def)}
${header(SECTION_TITLES[def.section], `${def.id}　${def.title}`)}
<table class="compact fixed"><colgroup><col style="width:44px"><col style="width:250px"><col style="width:120px"><col style="width:84px"><col></colgroup><thead><tr><th>行</th><th>送ったもの</th><th>期待</th><th>結果</th><th>返事の要点</th></tr></thead><tbody>${rows}</tbody></table>
${def.note ? `<p class="note">${esc(def.note)}</p>` : ''}
${checksHtml(def.id, def.checks)}
<a class="pageno" href="#toc">${page}</a>
</section>`
}

function coverHtml(info: CoverInfo): string {
  return `<section class="slide cover">
<p class="to">mermaid-render-api</p>
<h1>描画の見た目チェック<br>${esc(info.label)}</h1>
<p class="from">${esc(info.date)}<br>${esc(info.versions)}<br>${esc(info.servers)}</p>
</section>`
}

function guideHtml(page: number): string {
  const rows: Array<[string, string]> = [
    ['スライドの番号', '左上の「A-01」など。A〜J・X は区分。目次（次のページ）の区分を押すと飛べる。右下のページ番号を押すと目次へ戻る'],
    ['見る点の番号', '下の「A-01-2」など。問題があれば、この番号で伝える'],
    ['表の行', 'H の表は「H-01 の行 3」のように伝える'],
    ['赤い枠・×', '自動チェックで合わなかったもの。中身は画像の下と 0-04 の一覧'],
    ['市松模様', '画像の透明な所。背景を指定しないときは透明が正しい'],
    ['SVG の見た目', 'API と同じフォントの入ったブラウザで、画像として表示したもの'],
    ['自動チェック', '返事の番号、警告、PNG の大きさ＝図×倍率、画素数の上限、四隅の色']
  ]
  return `<section class="slide">
${header('0. この資料の見方', '0-01　番号の見方と記号')}
<table><tbody>${rows.map(([a, b]) => `<tr><th>${esc(a)}</th><td>${esc(b).replace('0-04 の一覧', '<a href="#failures" class="link">0-04 の一覧</a>')}</td></tr>`).join('')}</tbody></table>
<span class="pageno">${page}</span>
</section>`
}

function tocHtml(page: number, counts: Record<string, number>, firstPages: Record<string, number>): string {
  const rows = Object.entries(SECTION_TITLES)
    .filter(([key]) => counts[key])
    .map(
      ([key, title]) =>
        `<tr><td><a href="#sec-${key}">${esc(title)}</a></td><td class="num">${counts[key]} 枚</td><td class="num"><a href="#sec-${key}">${firstPages[key]} ページ</a></td></tr>`
    )
    .join('')
  return `<section class="slide" id="toc">
${header('0. この資料の見方', '0-02　区分（どの指定を、どこで見るか）')}
<table class="compact"><thead><tr><th>区分（押すとそのページへ）</th><th>枚数</th><th>始まり</th></tr></thead><tbody>${rows}</tbody></table>
<span class="pageno">${page}</span>
</section>`
}

function coverageHtml(items: CoverageItem[], page: number): string {
  const rows = items
    .map((c) => `<tr class="${c.ok ? '' : 'bad'}"><td class="num">${c.ok ? '✓' : '×'}</td><td>${esc(c.title)}</td><td class="small">${esc(c.detail)}</td></tr>`)
    .join('')
  return `<section class="slide">
${header('0. この資料の見方', '0-03　漏れが無いかの確認（自動）')}
<table class="compact"><thead><tr><th></th><th>確かめたこと</th><th>結果</th></tr></thead><tbody>${rows}</tbody></table>
<p class="note">一覧は、動いているサーバー（GET /capabilities）・入っている Mermaid・ソースコードから毎回読み取る。手で書いた一覧ではないので、増えた種類や指定も自動で入る</p>
<span class="pageno">${page}</span>
</section>`
}

const FAILURES_PER_PAGE = 8

function failuresHtml(failures: Failure[], startPage: number): string[] {
  if (failures.length === 0) {
    return [`<section class="slide" id="failures">
${header('0. この資料の見方', '0-04　自動チェックで × になったもの')}
<p class="lead">ありません。すべての自動チェックが ✓ でした。目で見る点（各ページの下の番号）を確かめてください。</p>
<span class="pageno">${startPage}</span>
</section>`]
  }
  const pages: string[] = []
  for (let i = 0; i < failures.length; i += FAILURES_PER_PAGE) {
    const chunk = failures.slice(i, i + FAILURES_PER_PAGE)
    const n = pages.length + 1
    const total = Math.ceil(failures.length / FAILURES_PER_PAGE)
    pages.push(`<section class="slide"${n === 1 ? ' id="failures"' : ''}>
${header('0. この資料の見方', `0-04　自動チェックで × になったもの（${failures.length} 件・${n}/${total}）`)}
<table class="compact"><thead><tr><th>番号</th><th>どこ</th><th>合わなかったこと</th></tr></thead><tbody>${chunk
      .map((f) => `<tr><td class="num"><a href="#${slideAnchor(f.id.split(' ')[0])}">${esc(f.id)}</a></td><td>${esc(f.where)}</td><td class="small">${esc(f.label)}</td></tr>`)
      .join('')}</tbody></table>
<span class="pageno">${startPage + pages.length}</span>
</section>`)
  }
  return pages
}

/** Anchor of one slide, e.g. "s-A-01" (used by the failure list). */
function slideAnchor(id: string): string {
  return `s-${id}`
}

/** Marks the first slide of each section so the contents page can jump to it. */
const sectionsSeen = new Set<string>()
function sectionAnchor(def: { section: string }): string {
  if (sectionsSeen.has(def.section)) return ''
  sectionsSeen.add(def.section)
  return `<a id="sec-${def.section}"></a>`
}

export function buildHtml(input: {
  cover: CoverInfo
  coverage: CoverageItem[]
  failures: Failure[]
  slides: Array<BuiltImageSlide | BuiltTableSlide>
}): string {
  const counts: Record<string, number> = {}
  for (const s of input.slides) counts[s.def.section] = (counts[s.def.section] ?? 0) + 1
  const failurePages = failuresHtml(input.failures, 5)
  // Page where each section starts, for the links on the contents page.
  const firstPages: Record<string, number> = {}
  input.slides.forEach((s, i) => {
    firstPages[s.def.section] ??= 5 + failurePages.length + i
  })
  const pages: string[] = [coverHtml(input.cover), guideHtml(2), tocHtml(3, counts, firstPages), coverageHtml(input.coverage, 4)]
  pages.push(...failurePages)
  for (const slide of input.slides) {
    const page = pages.length + 1
    pages.push('panels' in slide ? imageSlideHtml(slide, page) : tableSlideHtml(slide, page))
  }
  return `<!DOCTYPE html>
<html lang="ja"><head><meta charset="UTF-8"><title>描画の見た目チェック ${esc(input.cover.label)}</title>
<style>${CSS}</style></head><body>
${pages.join('\n')}
</body></html>`
}

const CSS = `
:root{--ink:#1F2933;--sub:#52606D;--slate:#1F2A37;--accent:#1D4ED8;--line:#E3E7EC;--bad:#C81E1E;}
*{box-sizing:border-box;margin:0;padding:0;}
@page{size:960px 540px;margin:0;}
html,body{background:#fff;}
body{font-family:"Noto Sans CJK JP","Hiragino Sans",sans-serif;color:var(--ink);}
.slide{width:960px;height:540px;overflow:hidden;position:relative;padding:22px 40px 30px;background:#fff;
  page-break-after:always;break-after:page;display:flex;flex-direction:column;gap:6px;}
.pageno{position:absolute;right:20px;bottom:8px;font-size:12pt;color:#9AA5B1;}
.kicker{font-size:12pt;font-weight:700;color:var(--accent);}
h2{font-size:18pt;font-weight:700;line-height:1.25;}
.lead{font-size:16pt;line-height:1.5;margin-top:20px;}
.note{font-size:12pt;color:var(--sub);line-height:1.35;}
.grid{flex:1;min-height:0;display:grid;gap:8px;}
.panel{display:flex;flex-direction:column;min-height:0;border:2px solid var(--line);border-radius:6px;padding:3px;}
.panel.failed{border-color:var(--bad);}
.plabel{font-size:12pt;font-weight:700;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.pimg{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden;}
.pimg img{max-width:100%;max-height:100%;object-fit:contain;}
.checker{background-color:#fff;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><rect width='8' height='8' fill='%23E5E7EB'/><rect x='8' y='8' width='8' height='8' fill='%23E5E7EB'/></svg>");}
.perr{font-size:12pt;color:var(--bad);padding:6px;line-height:1.35;word-break:break-all;background:#fff;}
.pcap{font-size:12pt;color:var(--sub);line-height:1.3;}
.pcap div{overflow-wrap:anywhere;}
.checks{list-style:none;font-size:12pt;line-height:1.4;border-top:2px solid var(--line);padding-top:4px;}
.cid{display:inline-block;min-width:64px;font-weight:700;color:var(--accent);margin-right:6px;}
.cover{background:var(--slate);color:#fff;justify-content:center;padding:54px 68px;}
.cover .to{font-size:18pt;font-weight:700;margin-bottom:28px;}
.cover h1{font-size:26pt;font-weight:700;line-height:1.35;margin-bottom:18px;}
.cover .from{font-size:14pt;color:#AEB9C7;line-height:1.7;}
table{width:100%;border-collapse:collapse;font-size:14pt;}
th,td{border:2px solid var(--line);padding:6px 12px;text-align:left;vertical-align:middle;line-height:1.35;}
th{background:#F1F5F9;color:var(--sub);font-weight:700;}
table.compact th,table.compact td{padding:3px 10px;}
td.num{white-space:nowrap;font-weight:700;}
a{color:inherit;text-decoration:none;}
table a,a.link{color:var(--accent);}
td.small{font-size:12pt;word-break:break-all;}
tr.bad td{background:#FDECEC;}
table.fixed{table-layout:fixed;}
table.fixed td{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
td.one{word-break:normal;}
`
