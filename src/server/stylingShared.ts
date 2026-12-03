/**
 * The words and the recipe CSS shared by the styling guidance (stylingGuide.ts)
 * and the tool that measures it (test/helpers/stylingProbe.ts).
 *
 * Kept apart from stylingGuide.ts so that the measuring tool never loads the
 * generated table (stylingSupportTable.ts): scripts/styling-support.ts must be
 * able to run while that file is missing or has an older shape.
 */

export const STYLING_TOOL_KEYS = [
  'theme_variables',
  'theme_css',
  'class_def_style',
  'html_label',
  'diagram_config'
] as const
export type StylingTool = (typeof STYLING_TOOL_KEYS)[number]

/** works: the probe changed the picture. no_effect: drawn, nothing changed. rejected: not drawn. */
export type StylingOutcome = 'works' | 'no_effect' | 'rejected' | 'not_available'

export interface StylingSupportEntry {
  tools: Record<StylingTool, StylingOutcome>
  /** The two halves of the rounded-corner recipe, measured separately. */
  recipe: { corner_radius: StylingOutcome; line_width: StylingOutcome }
  tried: { class_def_style: string; diagram_config: string | null }
}

/**
 * themeCSS that rounds boxes, and themeCSS that sets the width of connecting
 * lines. `!important` is needed because Mermaid's own rules are more specific.
 * Shared with the probes so the measured CSS is the published CSS.
 */
export function cornerRadiusThemeCss(radius: string): string {
  return `.node rect, .cluster rect, rect.actor, rect.note { rx: ${radius}px !important; ry: ${radius}px !important; }`
}

export function lineWidthThemeCss(lineWidth: string): string {
  return (
    '.flowchart-link, .edgePath .path, .transition, .relation, .messageLine0, .messageLine1 ' +
    `{ stroke-width: ${lineWidth}px !important; }`
  )
}
