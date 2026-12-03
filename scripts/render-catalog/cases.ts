/**
 * What the render catalog draws. One slide = one point of view; every slide
 * changes one thing from the defaults (or one known risky pair), so the
 * sections do not overlap. Coverage (every diagram type, request field,
 * warning and error type) is checked by coverage.ts, not by hand.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { TITLED_FLOWCHART, WIDE_FLOWCHART, gridDiagram } from '../../test/e2e/helpers.js'
import { SLIDE_THEME_CSS, SLIDE_THEME_VARIABLES } from './slideTheme.js'

export type ServerKey = 'main' | 'cli' | 'baseline' | 'limits' | 'queue'

export interface Shot {
  label: string
  server?: ServerKey
  body: Record<string, unknown>
  /** Sent as is instead of JSON.stringify(body) (for keys JSON.stringify drops). */
  rawBody?: string
  expectStatus?: number
  expectWarnings?: string[]
  expectNoWarnings?: boolean
  /** Expected colour of the four corners: 'transparent' or #RRGGBB. */
  expectCorners?: string
  /** Also require the text of every node to sit in the middle of its shape (SVG only). */
  checkCentered?: boolean
  /** Show only this part of the PNG (in CSS px of the diagram), enlarged. */
  cropCss?: { x: number; y: number; width: number; height: number }
}

export interface ImageSlide {
  kind: 'images'
  id: string
  section: SectionKey
  title: string
  shots: Shot[]
  checks: string[]
  columns?: number
  note?: string
  /**
   * Compare the first two shots pixel by pixel and add a third "difference" panel.
   * true: they must look the same (0.5% at most). 'changed': only show how much changed.
   */
  compare?: boolean | 'changed'
}

export interface TableSlide {
  kind: 'table'
  id: string
  section: SectionKey
  title: string
  /** Each row is one request; the result columns are filled in after rendering. */
  rows: Array<{ label: string; shot: Shot; concurrent?: number }>
  checks: string[]
  note?: string
}

export type SlideDef = ImageSlide | TableSlide

export type SectionKey = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'X'

export const SECTION_TITLES: Record<SectionKey, string> = {
  A: 'A. 図の全種類（SVG と PNG）',
  B: 'B. 倍率',
  C: 'C. 色・背景・題名・設定',
  D: 'D. 配置（dagre と ELK）',
  E: 'E. 文字と部品',
  F: 'F. 大きさの端',
  G: 'G. 予備の描き方（CLI 方式）',
  H: 'H. 失敗と警告の返事',
  I: 'I. 前の版との並べ比べ',
  J: 'J. ページに合わせたカスタマイズ（themeCSS なし・あり）',
  X: 'X. 組み合わせ：全種類 × 暗いテーマ'
}

const FIXTURES = join(process.cwd(), 'test/fixtures')
const TYPES_DIR = join(FIXTURES, 'render-catalog/types')
const ALIASES_DIR = join(FIXTURES, 'render-catalog/aliases')
const COMPARE_DIR = join(FIXTURES, 'render-compare')

/** Diagram types in the order shown, with a Japanese name. Key = Mermaid's detector id = file name. */
export const TYPE_NAMES: Record<string, string> = {
  'flowchart-v2': 'フローチャート',
  sequence: 'シーケンス図',
  classDiagram: 'クラス図',
  stateDiagram: '状態遷移図',
  er: 'ER 図',
  gantt: 'ガントチャート',
  pie: '円グラフ',
  journey: 'ユーザージャーニー',
  gitGraph: 'Git グラフ',
  mindmap: 'マインドマップ',
  timeline: 'タイムライン',
  quadrantChart: '4象限チャート',
  xychart: 'XY チャート',
  sankey: 'サンキー図',
  requirement: '要求図',
  c4: 'C4 図',
  block: 'ブロック図',
  packet: 'パケット図',
  kanban: 'かんばん',
  architecture: 'アーキテクチャ図',
  radar: 'レーダーチャート',
  treemap: 'ツリーマップ',
  treeView: 'ツリー表示',
  ishikawa: '特性要因図（石川）',
  venn: 'ベン図',
  wardley: 'ワードリーマップ',
  cynefin: 'カネヴィン',
  eventmodeling: 'イベントモデリング',
  swimlane: 'スイムレーン',
  railroad: '鉄道図（基本）',
  railroadEbnf: '鉄道図（EBNF）',
  railroadAbnf: '鉄道図（ABNF）',
  railroadPeg: '鉄道図（PEG）',
  info: '情報表示',
  zenuml: 'ZenUML'
}

/** Old ways of writing that Mermaid still detects as their own ids. */
export const ALIAS_NAMES: Record<string, string> = {
  flowchart: 'graph（古い描き方の指定）',
  class: 'classDiagram（古い描き方の指定）',
  state: 'stateDiagram（古い描き方の指定）',
  'flowchart-elk': 'flowchart-elk（書き出しで ELK）'
}

export function readTypeCode(id: string): string {
  return readFileSync(join(TYPES_DIR, `${id}.mmd`), 'utf8')
}

export function listTypeFiles(): string[] {
  return readdirSync(TYPES_DIR).filter((f) => f.endsWith('.mmd')).map((f) => f.replace(/\.mmd$/, ''))
}

export function listAliasFiles(): string[] {
  return readdirSync(ALIASES_DIR).filter((f) => f.endsWith('.mmd')).map((f) => f.replace(/\.mmd$/, ''))
}

function readAliasCode(id: string): string {
  return readFileSync(join(ALIASES_DIR, `${id}.mmd`), 'utf8')
}

function readCompareCode(file: string): string {
  return readFileSync(join(COMPARE_DIR, file), 'utf8')
}

const pad = (n: number) => String(n).padStart(2, '0')

const svg = (code: string, extra: Record<string, unknown> = {}) => ({ code, format: 'svg', ...extra })
const png = (code: string, extra: Record<string, unknown> = {}) => ({ code, format: 'png', ...extra })

const FLOW = readTypeCode('flowchart-v2')
/** The same flowchart drawn left to right: easier to see in wide panels. */
const FLOW_LR = FLOW.replace('flowchart TD', 'flowchart LR')
const ELK_SAMPLE = [
  'flowchart LR',
  '  A[受付] --> B[確かめる]',
  '  A --> C[設定を作る]',
  '  B --> D[描く]',
  '  C --> D',
  '  A --> D',
  '  D --> E[返す]',
  '  B --> E'
].join('\n')
const NO_TITLE_FLOW = 'flowchart LR\n  A[題名なし] --> B[図]'
const UNSUPPORTED_TITLE = '---\n{ title: "流れの書き方の題名" }\n---\nflowchart LR\n  A[題名の書き方が特殊] --> B[図]'

function sectionA(): SlideDef[] {
  const typeIds = Object.keys(TYPE_NAMES)
  const slides: SlideDef[] = typeIds.map((id, i) => ({
    kind: 'images',
    id: `A-${pad(i + 1)}`,
    section: 'A',
    title: `${TYPE_NAMES[id]}（${id}）`,
    shots: [
      { label: 'SVG', body: svg(readTypeCode(id)) },
      { label: 'PNG（3倍）', body: png(readTypeCode(id)) }
    ],
    checks: [
      'SVG の図が最後まで描けている（切れ・はみ出しが無い）',
      'PNG が SVG と同じ形・同じ文字になっている',
      '文字が欠けていない（□ や文字化けが無い）'
    ]
  }))
  slides.push({
    kind: 'images',
    id: `A-${pad(typeIds.length + 1)}`,
    section: 'A',
    title: '古い書き方・別の書き出し（SVG）',
    columns: 2,
    shots: Object.keys(ALIAS_NAMES).map((id) => ({ label: ALIAS_NAMES[id], body: svg(readAliasCode(id)) })),
    checks: ['4つとも描けている（エラーになったものは理由を見る）', '新しい書き方と同じ見た目になっている'],
    note: '古い書き方は、図の先頭の設定（defaultRenderer: dagre-d3）で選ばれる'
  })
  return slides
}

function sectionB(): SlideDef[] {
  const scales = [1, 2, 3, 4]
  return [
    {
      kind: 'images',
      id: 'B-01',
      section: 'B',
      title: 'PNG の倍率 1〜4（全体）',
      columns: 2,
      shots: scales.map((s) => ({ label: `scale ${s}`, body: png(FLOW, { scale: s }) })),
      checks: ['4枚とも同じ形', '画像の画素数が「図の大きさ × 倍率」になっている（下の数字）']
    },
    {
      kind: 'images',
      id: 'B-02',
      section: 'B',
      title: 'PNG の倍率 1〜4（一部を拡大）',
      columns: 4,
      shots: scales.map((s) => ({
        label: `scale ${s}`,
        body: png(FLOW, { scale: s }),
        cropCss: { x: 100, y: 125, width: 150, height: 80 }
      })),
      checks: ['倍率が大きいほど、文字と線がくっきりしている', '拡大しても文字や線がずれていない'],
      note: '同じ範囲（ひし形のまわり 150×80）を、同じ大きさに並べている'
    }
  ]
}

function sectionC(): SlideDef[] {
  const themes = ['base', 'default', 'dark', 'forest', 'neutral']
  const backgrounds: Array<[string, Record<string, unknown>, string]> = [
    ['指定なし', {}, 'transparent'],
    ['transparent', { background_color: 'transparent' }, 'transparent'],
    ['#FFFFFF', { background_color: '#FFFFFF' }, '#FFFFFF'],
    ['#1F6FB4', { background_color: '#1F6FB4' }, '#1F6FB4']
  ]
  return [
    {
      kind: 'images',
      id: 'C-01',
      section: 'C',
      title: 'テーマ5種（PNG）',
      columns: 3,
      shots: themes.map((t) => ({ label: `theme: ${t}`, body: png(FLOW_LR, { mermaid_config: { theme: t } }) })),
      checks: ['5つとも色が変わっている', '文字が読める（dark は背景が透明なので白地では読みにくい＝正しい動き）'],
      note: 'API の既定のテーマは base。市松模様は「透明」の意味'
    },
    {
      kind: 'images',
      id: 'C-02',
      section: 'C',
      title: '背景の色（PNG）',
      columns: 2,
      shots: backgrounds.map(([label, extra, corners]) => ({ label, body: png(FLOW_LR, extra), expectCorners: corners })),
      checks: ['指定なし・transparent は透明（市松模様が見える）', '#FFFFFF は白、#1F6FB4 は青で、図のまわりまで塗られている']
    },
    {
      kind: 'images',
      id: 'C-03',
      section: 'C',
      title: '背景の色（SVG）',
      columns: 2,
      shots: backgrounds.map(([label, extra, corners]) => ({ label, body: svg(FLOW_LR, extra), expectCorners: corners })),
      checks: ['C-02 の PNG と同じ色になっている']
    },
    {
      kind: 'images',
      id: 'C-04',
      section: 'C',
      title: '題名を消す指定（hide_title）',
      columns: 2,
      shots: [
        { label: '題名あり・指定なし', body: png(TITLED_FLOWCHART) },
        { label: '題名あり・hide_title: true', body: png(TITLED_FLOWCHART, { hide_title: true }) },
        {
          label: '題名なし・hide_title: true',
          body: png(NO_TITLE_FLOW, { hide_title: true }),
          expectWarnings: ['hide_title_no_effect']
        },
        {
          label: '特殊な書き方・hide_title: true',
          body: png(UNSUPPORTED_TITLE, { hide_title: true }),
          expectWarnings: ['hide_title_unsupported_format']
        }
      ],
      checks: [
        '右上は題名が消え、その分だけ図の上が詰まっている',
        '下の2つは警告が出て、図はそのまま描かれている（右下は題名が残る）'
      ]
    },
    {
      kind: 'images',
      id: 'C-05',
      section: 'C',
      title: '色と見た目の設定（themeVariables・themeCSS・htmlLabels）',
      columns: 2,
      shots: [
        { label: '指定なし', body: png(FLOW_LR) },
        {
          label: 'themeVariables（箱の色）',
          body: png(FLOW_LR, { mermaid_config: { themeVariables: { primaryColor: '#FFE4B5', primaryBorderColor: '#C05621' } } })
        },
        { label: 'themeCSS（枠を太く）', body: png(FLOW_LR, { mermaid_config: { themeCSS: '.node rect, .node polygon { stroke-width: 4px; }' } }) },
        { label: 'htmlLabels: false', body: png(FLOW_LR, { mermaid_config: { htmlLabels: false } }) }
      ],
      checks: ['右上は箱の色が薄い橙になっている', '左下は箱の枠が太い', '右下も文字が欠けずに描けている']
    },
    {
      kind: 'images',
      id: 'C-06',
      section: 'C',
      title: '図の種類ごとの設定（mermaid_config の各キー）',
      columns: 4,
      shots: [
        { label: 'flowchart（線・間隔）', body: png(FLOW, { mermaid_config: { flowchart: { curve: 'linear', nodeSpacing: 100, rankSpacing: 80, diagramPadding: 30, wrappingWidth: 120, useMaxWidth: false, defaultRenderer: 'dagre-wrapper' } } }) },
        { label: 'sequence（下の参加者なし）', body: png(readTypeCode('sequence'), { mermaid_config: { sequence: { mirrorActors: false } } }) },
        { label: 'gantt（文字を大きく）', body: png(readTypeCode('gantt'), { mermaid_config: { gantt: { fontSize: 18, barHeight: 30 } } }) },
        { label: 'er（箱の幅を広く）', body: png(readTypeCode('er'), { mermaid_config: { er: { minEntityWidth: 200 } } }) },
        { label: 'class（空の欄を消す）', body: png(readTypeCode('classDiagram'), { mermaid_config: { class: { hideEmptyMembersBox: true } } }) },
        { label: 'state（間隔を広く）', body: png(readTypeCode('stateDiagram'), { mermaid_config: { state: { nodeSpacing: 150, rankSpacing: 100 } } }) },
        { label: 'mindmap（余白を大きく）', body: png(readTypeCode('mindmap'), { mermaid_config: { mindmap: { padding: 30 } } }) }
      ],
      checks: ['それぞれ指定どおりに見た目が変わっている（A の同じ図と見比べる）', 'エラーや文字の欠けが無い']
    },
    {
      kind: 'images',
      id: 'C-07',
      section: 'C',
      title: 'SVG の後処理（post_process）',
      columns: 2,
      shots: [
        { label: 'rewrite_ids: false', body: svg(FLOW, { post_process: { rewrite_ids: false } }) },
        { label: 'strip_max_width: true', body: svg(FLOW, { post_process: { strip_max_width: true } }) }
      ],
      checks: ['どちらも見た目は A-01 の SVG と同じ'],
      note: '後処理は SVG の中の書き方（id・幅の指定）だけを変える。見た目は変わらないのが正しい'
    }
  ]
}

function sectionD(): SlideDef[] {
  const slides: SlideDef[] = [
    {
      kind: 'images',
      id: 'D-01',
      section: 'D',
      title: '配置の選び方（フローチャート）',
      columns: 3,
      shots: [
        { label: '指定なし（dagre）', body: png(ELK_SAMPLE) },
        { label: 'layout: "dagre"', body: png(ELK_SAMPLE, { mermaid_config: { layout: 'dagre' } }) },
        { label: 'layout: "elk"', body: png(ELK_SAMPLE, { mermaid_config: { layout: 'elk' } }) },
        { label: '図の先頭に layout: elk', body: png(`---\nconfig:\n  layout: elk\n---\n${ELK_SAMPLE}`) },
        { label: 'elk + mergeEdges', body: png(ELK_SAMPLE, { mermaid_config: { layout: 'elk', elk: { mergeEdges: true } } }) },
        { label: 'elk + keepEntryNodeOnTop', body: png(ELK_SAMPLE, { mermaid_config: { layout: 'elk', elk: { keepEntryNodeOnTop: true, forceNodeModelOrder: true } } }) }
      ],
      checks: ['上の左2つは同じ並び', 'ELK の4つは dagre と並びが違う', '線が箱に重なっていない']
    }
  ]
  const enums: Array<[string, string[]]> = [
    ['nodePlacementStrategy', ['SIMPLE', 'NETWORK_SIMPLEX', 'LINEAR_SEGMENTS', 'BRANDES_KOEPF']],
    ['nodePlacementAlignment', ['NONE', 'LEFTUP', 'LEFTDOWN', 'RIGHTUP', 'RIGHTDOWN', 'BALANCED']],
    ['cycleBreakingStrategy', ['GREEDY', 'DEPTH_FIRST', 'INTERACTIVE', 'MODEL_ORDER', 'GREEDY_MODEL_ORDER']],
    ['considerModelOrder', ['NONE', 'NODES_AND_EDGES', 'PREFER_EDGES', 'PREFER_NODES']]
  ]
  enums.forEach(([key, values], i) => {
    slides.push({
      kind: 'images',
      id: `D-${pad(i + 2)}`,
      section: 'D',
      title: `ELK の ${key}（全部の値）`,
      columns: 3,
      shots: values.map((v) => ({ label: v, body: png(ELK_SAMPLE, { mermaid_config: { layout: 'elk', elk: { [key]: v } } }) })),
      checks: ['どの値でもエラーにならず描けている', '線と箱が重なっていない']
    })
  })
  const elkTypes = ['stateDiagram', 'classDiagram', 'er', 'requirement', 'mindmap', 'block']
  for (let i = 0; i < elkTypes.length; i += 3) {
    const group = elkTypes.slice(i, i + 3)
    slides.push({
      kind: 'images',
      id: `D-${pad(slides.length + 1)}`,
      section: 'D',
      title: 'ほかの図の種類で ELK（上: dagre、下: elk）',
      columns: 3,
      shots: [
        ...group.map((id) => ({ label: `${TYPE_NAMES[id]}・dagre`, body: png(readTypeCode(id)) })),
        ...group.map((id) => ({ label: `${TYPE_NAMES[id]}・elk`, body: png(readTypeCode(id), { mermaid_config: { layout: 'elk' } }) }))
      ],
      checks: ['elk でもエラーにならず描けている', 'ELK に対応している図は並びが変わる（変わらない図は、その図が ELK に対応していない）']
    })
  }
  return slides
}

function sectionE(): SlideDef[] {
  const textCode = [
    'flowchart LR',
    '  A["日本語：漢字・ひらがな・カタカナ・ｶﾀｶﾅ"] --> B["記号 ①②③ ㈱ 〒 ～ — ※"]',
    '  B --> C["絵文字 🎉 ✅ 🚀 👍🏽"]',
    '  C --> D["English / 中文 / 한국어"]'
  ].join('\n')
  const htmlCode = [
    'flowchart LR',
    "  A[\"<div style='width:140px;text-align:left'><b>太字</b><br><span style='color:#1f6fb4'>青い字</span><br><i>斜体</i></div>\"] --> B[\"改行<br>2行目\"]"
  ].join('\n')
  const mathCode = 'flowchart LR\n  A["$$x^2 + y^2 = r^2$$"] --> B["$$\\frac{a}{b}$$"]'
  const fontInCode = '---\nconfig:\n  themeVariables:\n    fontFamily: "Comic Sans MS"\n---\nflowchart LR\n  A[図の中で入っていないフォント] --> B[代わりのフォント]'
  const iconCode = readCompareCode('icon.mmd')
  const two = (code: string) => [
    { label: 'SVG', body: svg(code) },
    { label: 'PNG（3倍）', body: png(code) }
  ]
  return [
    { kind: 'images', id: 'E-01', section: 'E', title: '日本語・記号・絵文字', columns: 1, shots: two(textCode), checks: ['全部の文字が出ている（□ が無い）', '絵文字がカラーで出ている（PNG）'] },
    { kind: 'images', id: 'E-02', section: 'E', title: '文字の飾り（HTML：太字・色・改行）', columns: 2, shots: two(htmlCode), checks: ['太字・青い字・斜体・改行が効いている'] },
    { kind: 'images', id: 'E-03', section: 'E', title: 'アイコン画像（data: の画像）', columns: 2, shots: two(iconCode), checks: ['アイコンが2つとも出ている', 'アイコンが箱からはみ出していない'] },
    { kind: 'images', id: 'E-04', section: 'E', title: '数式（KaTeX）', columns: 2, shots: two(mathCode), checks: ['数式が数式の形で出ている（$$ の文字のままではない）'] },
    {
      kind: 'images',
      id: 'E-05',
      section: 'E',
      title: 'フォントの指定',
      columns: 3,
      shots: [
        { label: '入っているフォント（明朝）', body: png(FLOW, { mermaid_config: { themeVariables: { fontFamily: 'Noto Serif CJK JP' } } }), expectNoWarnings: true },
        { label: '入っていないフォント（指定）', body: png(FLOW, { mermaid_config: { themeVariables: { fontFamily: 'Comic Sans MS' } } }), expectWarnings: ['font_not_installed'] },
        { label: '入っていないフォント（図の中）', body: png(fontInCode), expectWarnings: ['font_not_installed'] }
      ],
      checks: ['左は明朝体になっている', '中と右は警告が出て、代わりのフォントで文字が欠けずに出ている']
    }
  ]
}

/** Line breaks: <br> in its three spellings, line labels, Markdown strings, other diagram types. */
const BREAK_SAMPLES: Array<[string, string]> = [
  ['フローチャート', [
    'flowchart LR',
    '  A["br で改行<br>2行目<br>3行目"] --> B["br/ と br /<br/>2行目<br />3行目"]',
    '  B -->|"線の文字も<br>改行"| C["`**マークダウン**',
    'で改行した2行目`"]'
  ].join('\n')],
  ['シーケンス図', [
    'sequenceDiagram',
    '  participant A as 利用者<br>（2行の名前）',
    '  participant B as 描画API',
    '  A->>B: 1行目のメッセージ<br>2行目のメッセージ',
    '  Note over A,B: メモも<br>改行できる'
  ].join('\n')],
  ['状態遷移図', [
    'stateDiagram-v2',
    '  待機 --> 描画中 : 線の文字<br>2行目',
    '  描画中 --> 完了',
    '  note right of 描画中 : メモの1行目<br>メモの2行目'
  ].join('\n')],
  ['マインドマップ', [
    'mindmap',
    '  root(("`中心の文字',
    '2行目`"))',
    '    a["`枝の文字',
    '2行目`"]',
    '    b["br で<br>改行"]'
  ].join('\n')]
]

/** Long Japanese text: automatic wrapping, mixed with a long English word, in several diagram types. */
const LONG_SAMPLES: Array<[string, string]> = [
  ['フローチャート', [
    'flowchart LR',
    '  A["この文章はとても長い日本語の文で、箱の中で自動で折り返されるか、はみ出さないかを確かめるためのものです"] --> B["`マークダウンの文字列でも、長い日本語の文が自動で折り返されて、箱の中にきちんと収まるかを確かめます`"]',
    '  B --> C["英語の長い単語 Supercalifragilisticexpialidocious と日本語が混ざった場合でも収まるか"]'
  ].join('\n')],
  ['シーケンス図', [
    'sequenceDiagram',
    '  participant A as 利用者',
    '  participant B as 描画API',
    '  A->>B: 長い日本語のメッセージが矢印の上に一行でどこまで伸びるかを確かめるための文です',
    '  Note over A,B: メモに長い日本語を書いたときに、枠の中に収まって読めるかどうかを確かめます'
  ].join('\n')],
  ['状態遷移図', [
    'stateDiagram-v2',
    '  state "とても長い名前の状態で、箱の中に収まるかどうかを確かめる" as 長い状態',
    '  [*] --> 長い状態 : 線に付ける長い説明の文字が読めるかどうか',
    '  長い状態 --> [*]'
  ].join('\n')],
  ['マインドマップ', [
    'mindmap',
    '  root((長い文の確認))',
    '    a[枝にとても長い日本語の文を書いたときに、形の中に収まるかを確かめる]',
    '    b[短い枝]'
  ].join('\n')]
]

/** Padding: the same kinds of shapes with short, long and two-line text. */
const PADDING_CODE = [
  'flowchart LR',
  '  A[四角] --> B(角丸) --> C([スタジアム]) --> D((円))',
  '  E{ひし形} --> F{{六角形}} --> G["2行の<br>四角"] --> H[長めの文字が入った四角の箱]'
].join('\n')

function sectionELines(): SlideDef[] {
  const grid = (id: string, title: string, samples: Array<[string, string]>, format: 'svg' | 'png', checks: string[]): ImageSlide => ({
    kind: 'images',
    id,
    section: 'E',
    title,
    columns: 2,
    shots: samples.map(([label, code]) => ({ label, body: format === 'svg' ? svg(code) : png(code) })),
    checks
  })
  return [
    grid('E-06', '改行（SVG）', BREAK_SAMPLES, 'svg', [
      'br・br/・br / のどれでも改行されている（文字の「<br>」が見えていない）',
      '線の文字・メモ・マークダウンの文字列も改行されている',
      '改行した文字が形の中に収まっている'
    ]),
    grid('E-07', '改行（PNG）', BREAK_SAMPLES, 'png', ['E-06 の SVG と同じところで改行されている']),
    grid('E-08', '少し長い日本語（SVG）', LONG_SAMPLES, 'svg', [
      '長い文が途中で切れずに、全部読める',
      '折り返された文が形の中に収まっている（はみ出していない）',
      '英語の長い単語が混ざっても、形からはみ出していない'
    ]),
    grid('E-09', '少し長い日本語（PNG）', LONG_SAMPLES, 'png', ['E-08 の SVG と同じところで折り返されている']),
    {
      kind: 'images',
      id: 'E-10',
      section: 'E',
      title: '形の中の余白（文字が真ん中にあるか）',
      columns: 1,
      shots: [
        { label: 'SVG', body: svg(PADDING_CODE), checkCentered: true },
        { label: 'PNG（3倍）', body: png(PADDING_CODE) }
      ],
      checks: [
        'どの形でも、文字が真ん中にあり、まわりの余白が左右・上下でそろっている',
        '文字が枠にくっついていない（窮屈に見えない）',
        'PNG も SVG と同じ余白に見える'
      ],
      note: '余白は SVG を画面に置いて、文字の形そのものと図形の外枠の間を測っている（下の数字）'
    }
  ]
}

function sectionF(): SlideDef[] {
  const tall = ['flowchart TD', ...Array.from({ length: 30 }, (_, i) => `  N${i}[手順 ${i + 1}] --> N${i + 1}`), '  N30[終わり]'].join('\n')
  return [
    { kind: 'images', id: 'F-01', section: 'F', title: 'とても小さい図', columns: 2, shots: [{ label: 'SVG', body: svg('flowchart LR\n  A') }, { label: 'PNG（3倍）', body: png('flowchart LR\n  A') }], checks: ['小さくても切れずに描けている'] },
    { kind: 'images', id: 'F-02', section: 'F', title: '横に長い図（縮めない）', columns: 1, shots: [{ label: 'PNG（3倍）', body: png(WIDE_FLOWCHART) }, { label: 'SVG', body: svg(WIDE_FLOWCHART) }], checks: ['PNG の幅が「図の幅 × 3」になっている（下の数字）', '右端まで切れていない'] },
    {
      kind: 'images',
      id: 'F-03',
      section: 'F',
      title: '大きすぎる図（倍率を下げる）',
      columns: 2,
      shots: [
        { label: '20行×10個（3→1）', body: png(gridDiagram(20, 10, 300, 60)), expectWarnings: ['png_scale_reduced'] },
        { label: '22行×14個（3→小数）', body: png(gridDiagram(22, 14, 400, 80)), expectWarnings: ['png_scale_reduced'] }
      ],
      checks: ['警告が出て、倍率が下がっている（下の数字）', '画素数が上限（1,200万）以内', '図は切れずに全部入っている'],
      note: '表示は縮小している。実際の PNG は下の数字の大きさ'
    },
    { kind: 'images', id: 'F-04', section: 'F', title: '縦に長い図', columns: 2, shots: [{ label: 'SVG', body: svg(tall) }, { label: 'PNG（3倍）', body: png(tall) }], checks: ['下の端まで切れていない'] }
  ]
}

function thumbnails(prefix: SectionKey, extra: Record<string, unknown>, server: ServerKey, checks: string[]): SlideDef[] {
  const ids = [...Object.keys(TYPE_NAMES), ...Object.keys(ALIAS_NAMES)]
  const slides: SlideDef[] = []
  for (let i = 0; i < ids.length; i += 6) {
    const group = ids.slice(i, i + 6)
    slides.push({
      kind: 'images',
      id: `${prefix}-${pad(slides.length + 1)}`,
      section: prefix,
      title: `${TYPE_NAMES[group[0]] ?? ALIAS_NAMES[group[0]]} ほか ${group.length} 種類`,
      columns: 3,
      shots: group.map((id) => ({
        label: TYPE_NAMES[id] ?? ALIAS_NAMES[id],
        server,
        body: png(TYPE_NAMES[id] ? readTypeCode(id) : readAliasCode(id), extra)
      })),
      checks
    })
  }
  return slides
}

function sectionG(): SlideDef[] {
  const slides = thumbnails('G', {}, 'cli', [
    'すべて描けている（A の同じ図と同じ見た目）',
    '幅の広い図は縮んでいる（CLI 方式は前と同じ 800px の枠で撮るため。設計どおり）'
  ])
  slides.push({
    kind: 'images',
    id: `G-${pad(slides.length + 1)}`,
    section: 'G',
    title: 'CLI 方式で効かない指定（警告で知らせる）',
    columns: 3,
    shots: [
      { label: 'layout: elk（効かない）', server: 'cli', body: png(ELK_SAMPLE, { mermaid_config: { layout: 'elk', elk: { mergeEdges: true } } }), expectWarnings: ['option_ignored_in_cli_mode'] },
      { label: 'background_color（効かない）', server: 'cli', body: png(FLOW, { background_color: '#FFFFFF' }), expectWarnings: ['option_ignored_in_cli_mode'] },
      { label: 'hide_title（効く）', server: 'cli', body: png(TITLED_FLOWCHART, { hide_title: true }), expectNoWarnings: true }
    ],
    checks: ['左は dagre の並びのまま・中は透明のままで、どちらも警告が出ている', '右は題名が消えている']
  })
  return slides
}

function sectionH(): SlideDef[] {
  const bigBody = 'x'.repeat(130 * 1024)
  const bigCode = `flowchart LR\n  A["${'あ'.repeat(18_000)}"]`
  const heavy = gridDiagram(22, 14, 400, 80)
  const twelveUnknown = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`unknownKey${i + 1}`, true]))
  const errors: TableSlide = {
    kind: 'table',
    id: 'H-01',
    section: 'H',
    title: '失敗の返事（1/2）',
    rows: [
      { label: 'code が空', shot: { label: '', body: { code: '', format: 'svg' }, expectStatus: 400 } },
      { label: 'format が gif', shot: { label: '', body: { code: FLOW, format: 'gif' }, expectStatus: 400 } },
      { label: 'scale が 5', shot: { label: '', body: png(FLOW, { scale: 5 }), expectStatus: 400 } },
      { label: 'background_color が white', shot: { label: '', body: png(FLOW, { background_color: 'white' }), expectStatus: 400 } },
      { label: 'timeout_ms が 500', shot: { label: '', body: png(FLOW, { timeout_ms: 500 }), expectStatus: 400 } },
      { label: 'layout が tidy-tree', shot: { label: '', body: png(FLOW, { mermaid_config: { layout: 'tidy-tree' } }), expectStatus: 400 } },
      { label: '図の書き間違い', shot: { label: '', body: svg('flowchart LR\n  A --> '), expectStatus: 400 } }
    ],
    checks: ['どれも 400 で、どこが悪いか（error_field）が分かる', '書き間違いは何行目かが分かる']
  }
  const errors2: TableSlide = {
    kind: 'table',
    id: 'H-02',
    section: 'H',
    title: '失敗の返事（2/2）',
    rows: [
      { label: '図のコードが 50KB 超え', shot: { label: '', body: svg(bigCode), expectStatus: 400 } },
      { label: '本文が 116KB 超え', shot: { label: '', body: { code: bigBody, format: 'svg' }, expectStatus: 413 } },
      { label: 'themeCSS に禁止の書き方', shot: { label: '', body: png(FLOW, { mermaid_config: { themeCSS: '@import url(x.css);' } }), expectStatus: 400 } },
      { label: '描けない図（Git グラフの枝名が日本語）', shot: { label: '', body: svg('gitGraph\n  commit\n  branch 開発\n  checkout 開発\n  commit'), expectStatus: 500 } },
      { label: '時間切れ（大きい図・1秒）', shot: { label: '', body: png(heavy, { timeout_ms: 1000 }), expectStatus: 504 } },
      { label: '同時に来すぎ（受付の上限を超える）', concurrent: 3, shot: { label: '', server: 'limits', body: png(heavy), expectStatus: 429 } },
      { label: '描く順番待ちがいっぱい', concurrent: 4, shot: { label: '', server: 'queue', body: png(heavy, { scale: 1 }), expectStatus: 503 } }
    ],
    checks: ['どれも期待どおりの番号で、理由が JSON で返る', '429・503 は Retry-After（待つ秒数）が付いている'],
    note: '429・503 は、上限を小さくした試験用のサーバー（受付1本／描く場所1つ・順番待ち1本）に同時に送り、その中の1本の返事を載せている'
  }
  const warnings1: TableSlide = {
    kind: 'table',
    id: 'H-03',
    section: 'H',
    title: '警告の返事（1/2）',
    rows: [
      { label: '知らない設定', shot: { label: '', body: png(FLOW, { mermaid_config: { colour: 'red' } }), expectWarnings: ['unknown_key'] } },
      { label: '変えられない設定', shot: { label: '', body: png(FLOW, { mermaid_config: { securityLevel: 'loose', maxTextSize: 1, maxEdges: 1, startOnLoad: true, secure: [] } }), expectWarnings: ['locked_setting_override_ignored'] } },
      {
        label: '危ないキー（__proto__）',
        shot: { label: '', body: {}, rawBody: JSON.stringify({ code: FLOW, format: 'png' }).replace(/}$/, ',"mermaid_config":{"__proto__":{"polluted":true}}}'), expectWarnings: ['prototype_pollution_attempt'] }
      },
      { label: 'SVG だけの指定を PNG で', shot: { label: '', body: png(FLOW, { post_process: { strip_max_width: true } }), expectWarnings: ['svg_only_option_in_png'] } },
      { label: 'SVG で scale', shot: { label: '', body: svg(FLOW, { scale: 2 }), expectWarnings: ['scale_ignored_for_svg'] } }
    ],
    checks: ['どれも 200 で画像が返り、警告の code が期待どおり', '警告の hint を読めば直し方が分かる']
  }
  const warnings2: TableSlide = {
    kind: 'table',
    id: 'H-04',
    section: 'H',
    title: '警告の返事（2/2）',
    rows: [
      { label: '大きすぎる PNG', shot: { label: '', body: png(gridDiagram(20, 10, 300, 60)), expectWarnings: ['png_scale_reduced'] } },
      { label: '入っていないフォント', shot: { label: '', body: png(FLOW, { mermaid_config: { themeVariables: { fontFamily: 'Comic Sans MS' } } }), expectWarnings: ['font_not_installed'] } },
      { label: '題名が無いのに hide_title', shot: { label: '', body: png(NO_TITLE_FLOW, { hide_title: true }), expectWarnings: ['hide_title_no_effect'] } },
      { label: '題名の書き方が特殊', shot: { label: '', body: png(UNSUPPORTED_TITLE, { hide_title: true }), expectWarnings: ['hide_title_unsupported_format'] } },
      { label: 'CLI 方式で効かない指定', shot: { label: '', server: 'cli', body: png(FLOW, { background_color: '#FFFFFF' }), expectWarnings: ['option_ignored_in_cli_mode'] } },
      { label: '警告が多すぎる（12個）', shot: { label: '', body: png(FLOW, { mermaid_config: twelveUnknown }), expectWarnings: ['warnings_truncated'] } }
    ],
    checks: ['どれも 200 で画像が返り、警告の code が期待どおり', '警告が多いときは 10 個に切り詰め、最後に warnings_truncated が付く']
  }
  return [errors, errors2, warnings1, warnings2]
}

interface CompareCase {
  name: string
  file: string
}

function sectionI(): SlideDef[] {
  const cases = (JSON.parse(readFileSync(join(COMPARE_DIR, 'cases.json'), 'utf8')) as { cases: CompareCase[] }).cases
  return cases.map((c, i) => ({
    kind: 'images',
    id: `I-${pad(i + 1)}`,
    section: 'I',
    title: `前の版と新しい版：${c.name}（SVG）`,
    // A long, flat diagram is easier to see when the three pictures are stacked.
    columns: c.name.startsWith('wide') ? 1 : 3,
    compare: true,
    shots: [
      { label: '前の版', server: 'baseline', body: svg(readCompareCode(c.file)) },
      { label: '新しい版', body: svg(readCompareCode(c.file)) }
    ],
    checks: ['前の版と新しい版で、形・文字・色が同じに見える', '赤い所（違う画素）が文字の縁などの細かい所だけ'],
    note: '違う画素の割合が 0.5% 以下なら自動で合格。超えたら目で見て判断する'
  }))
}

/**
 * Plain boxes only. A look check must not start from shapes that are already
 * round (the type sample begins with a stadium shape), or the "before" picture
 * hides what the rounding changes.
 */
const PLAIN_BOX_FLOW = [
  'flowchart TD',
  '  A[受付] --> B{入力は正しい？}',
  '  B -->|はい| C[描画する]',
  '  B -->|いいえ| D[エラーを返す]',
  '  C --> E[保存]',
  '  E --> F[完了]'
].join('\n')

const SLIDE_VARIABLES = { theme: 'base', themeVariables: SLIDE_THEME_VARIABLES }
const SLIDE_VARIABLES_AND_CSS = { ...SLIDE_VARIABLES, themeCSS: SLIDE_THEME_CSS }
const CUSTOM_CHECKS = [
  '左（色と字だけ）でも、スライドの色（紺の字・青緑の線・白い箱）になっている',
  '右（themeCSS も）は、線の太さ・角の丸み・線の文字の強調がそろっている',
  '左右とも、文字が読めて、形からはみ出していない'
]

/**
 * Page-fitted customization: the same diagram with only Mermaid's color and
 * size settings (themeVariables), and with themeCSS added. The third panel
 * shows where themeCSS changed the picture.
 */
function sectionJ(): SlideDef[] {
  const pair = (code: string, extra: Record<string, unknown> = {}) => [
    { label: '色と字だけ（themeVariables）', body: svg(code, { ...extra, mermaid_config: SLIDE_VARIABLES }) },
    { label: '＋ themeCSS', body: svg(code, { ...extra, mermaid_config: SLIDE_VARIABLES_AND_CSS }) }
  ]
  const slideFixtures: Array<[string, string]> = [
    ['slide-tuned.mmd', 'スライド用に工夫した図（書き方の工夫だけ／＋ themeCSS）'],
    ['slide-equal-boxes.mmd', '箱の大きさをそろえた図（書き方の工夫だけ／＋ themeCSS）']
  ]
  const slides: SlideDef[] = slideFixtures.map(([file, title], i) => ({
    kind: 'images',
    id: `J-${pad(i + 1)}`,
    section: 'J',
    title,
    columns: 3,
    compare: 'changed',
    shots: [
      { label: '書き方の工夫だけ', body: svg(readCompareCode(file)) },
      { label: '＋ themeCSS', body: svg(readCompareCode(file), { mermaid_config: { themeCSS: SLIDE_THEME_CSS } }) }
    ],
    checks: [
      '右は、箱の角が丸く、線と枠の太さがそろっている',
      'themeCSS を足しても、色・字の大きさ・箱の大きさ（書き方の工夫）は崩れていない',
      '文字が形からはみ出していない'
    ],
    note: 'どちらも図の書き方（classDef・style・箱の文字の HTML）で色と字を決めている。右は themeCSS を足しただけ'
  }))
  // info only prints the version: there is nothing to customize.
  for (const id of Object.keys(TYPE_NAMES).filter((t) => t !== 'info')) {
    slides.push({
      kind: 'images',
      id: `J-${pad(slides.length + 1)}`,
      section: 'J',
      title: `${TYPE_NAMES[id]}：スライドの色に合わせる`,
      columns: 3,
      compare: 'changed',
      shots: pair(id === 'flowchart-v2' ? PLAIN_BOX_FLOW : readTypeCode(id)),
      checks: CUSTOM_CHECKS,
      note:
        id === 'flowchart-v2'
          ? '右端の赤は、themeCSS で変わった所。箱は四角い箱の書き方だけにしてある（元から丸い形で比べないため）'
          : '右端の赤は、themeCSS で変わった所。赤が無ければ、この図には themeCSS が効いていない'
    })
  }
  return slides
}

function sectionX(): SlideDef[] {
  return thumbnails('X', { mermaid_config: { theme: 'dark' }, background_color: '#333333' }, 'main', [
    'すべてで文字が読める',
    '線や箱が背景に溶けていない'
  ])
}

export function buildSlideDefs(options: { withBaseline: boolean; withCli: boolean; withLimits: boolean }): SlideDef[] {
  const slides = [...sectionA(), ...sectionB(), ...sectionC(), ...sectionD(), ...sectionE(), ...sectionELines(), ...sectionF()]
  if (options.withCli) slides.push(...sectionG())
  slides.push(...sectionH().map((s) => filterRows(s, options)))
  if (options.withBaseline) slides.push(...sectionI())
  slides.push(...sectionJ(), ...sectionX())
  return slides
}

/** Drops rows whose server is not available (they then show up as missing coverage). */
function filterRows(slide: SlideDef, options: { withCli: boolean; withLimits: boolean }): SlideDef {
  if (slide.kind !== 'table') return slide
  return {
    ...slide,
    rows: slide.rows.filter((r) => {
      if (r.shot.server === 'cli') return options.withCli
      if (r.shot.server === 'limits' || r.shot.server === 'queue') return options.withLimits
      return true
    })
  }
}
