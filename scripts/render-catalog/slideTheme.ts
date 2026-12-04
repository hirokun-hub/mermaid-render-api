/**
 * A slide-like look used to show how far each diagram type can be customized.
 * Navy text, one teal accent, white cards with a light gray-blue border.
 *
 * SLIDE_THEME_VARIABLES: only Mermaid's official knobs (colors and sizes).
 * SLIDE_THEME_CSS: what the knobs cannot reach (line width, round corners,
 * emphasis). `!important` is needed because Mermaid's own rules are more specific.
 */
const NAVY = '#13233F'
const TEAL = '#0E7C86'
const TEAL_SOFT = '#E6F2F3'
const BORDER = '#C9D3DF'
const PAPER = '#F5F7FA'
const SERIES = ['#0E7C86', '#3FA3AB', '#7CC4C9', '#B5DDE0', '#5B6B82', '#9AA8BB']

export const SLIDE_THEME_VARIABLES: Record<string, unknown> = {
  fontSize: '16px',
  textColor: NAVY,
  primaryColor: '#FFFFFF',
  primaryBorderColor: BORDER,
  primaryTextColor: NAVY,
  secondaryColor: TEAL_SOFT,
  secondaryBorderColor: '#A9D3D7',
  secondaryTextColor: NAVY,
  tertiaryColor: PAPER,
  tertiaryBorderColor: BORDER,
  tertiaryTextColor: NAVY,
  lineColor: TEAL,
  mainBkg: '#FFFFFF',
  nodeBorder: BORDER,
  clusterBkg: PAPER,
  clusterBorder: BORDER,
  edgeLabelBackground: '#FFFFFF',
  noteBkgColor: '#FFF8E6',
  noteBorderColor: '#E8D9A8',
  noteTextColor: NAVY,
  actorBkg: '#FFFFFF',
  actorBorder: BORDER,
  actorTextColor: NAVY,
  signalColor: TEAL,
  signalTextColor: NAVY,
  ...Object.fromEntries(SERIES.map((c, i) => [`pie${i + 1}`, c])),
  ...Object.fromEntries(SERIES.map((c, i) => [`cScale${i}`, c])),
  // Text on the two darkest series colors is white so it stays readable.
  ...Object.fromEntries(SERIES.map((_, i) => [`cScaleLabel${i}`, i < 2 ? '#FFFFFF' : NAVY])),
  ...Object.fromEntries(SERIES.map((c, i) => [`git${i}`, c])),
  pieStrokeColor: '#FFFFFF',
  pieOuterStrokeColor: BORDER,
  xyChart: { plotColorPalette: SERIES.join(', ') }
}

export const SLIDE_THEME_CSS = [
  '.node rect, .node polygon, .node circle, .node ellipse, .node path { stroke-width: 1.5px !important; }',
  '.node rect, .cluster rect, rect.actor, rect.note { rx: 8px !important; ry: 8px !important; }',
  '.cluster rect { stroke-dasharray: 4 4 !important; }',
  `.flowchart-link, .edgePath .path, .transition, .relation, .messageLine0, .messageLine1 { stroke-width: 2px !important; }`,
  `.edgeLabel, .edgeLabel p, .edgeLabel span { color: ${TEAL} !important; font-weight: 600 !important; }`,
  `.nodeLabel b, .nodeLabel strong, .cluster-label span { font-weight: 700 !important; }`,
  `.titleText, .pieTitleText, text.title { font-weight: 700 !important; fill: ${NAVY} !important; }`
].join('\n')
