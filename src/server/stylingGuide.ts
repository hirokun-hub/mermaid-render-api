import { cornerRadiusThemeCss, lineWidthThemeCss, type StylingTool } from './stylingShared.js'
import { STYLING_SUPPORT, STYLING_SUPPORT_ALIASES, STYLING_SUPPORT_MEASURED_WITH } from './stylingSupportTable.js'

export {
  cornerRadiusThemeCss,
  lineWidthThemeCss,
  STYLING_TOOL_KEYS,
  type StylingOutcome,
  type StylingSupportEntry,
  type StylingTool
} from './stylingShared.js'

/**
 * Styling guidance published by GET /capabilities.
 *
 * The API does not apply any of this by itself (no presets): it only tells an
 * AI which ways of changing the look reach which diagram type. The per-type
 * results are measured, not written by hand: scripts/styling-support.ts draws
 * the probes and writes stylingSupportTable.ts, and the A9 e2e test measures
 * again and fails when the published table differs.
 */

function roundedCornersThemeCss(radius: string, lineWidth: string): string {
  return `${cornerRadiusThemeCss(radius)} ${lineWidthThemeCss(lineWidth)}`
}

const EXAMPLE_RADIUS_PX = '6'
const EXAMPLE_LINE_WIDTH_PX = '2'

const TOOL_GUIDE: Record<StylingTool, { how: string; probe: string }> = {
  theme_variables: {
    how:
      'Colors and sizes of the whole diagram: mermaid_config.themeVariables (or themeVariables in the front matter ' +
      'config). Color variables need theme "base"; in the front matter write `theme: base` next to them.',
    probe: 'theme base with primaryColor, primaryTextColor, primaryBorderColor, lineColor, secondaryColor, tertiaryColor, textColor'
  },
  theme_css: {
    how:
      'Any CSS for the SVG: mermaid_config.themeCSS (or themeCSS in the front matter config). It reaches every ' +
      'diagram type marked works, but class names differ by type, so a selector written for one type may not ' +
      'match another. Use !important to win over Mermaid\'s own rules.',
    probe: 'element selectors (rect, path, circle, ellipse, polygon, line, polyline, text, tspan, span, p, div)'
  },
  class_def_style: {
    how: 'Style single parts from the diagram code. The syntax differs by type: see tried.class_def_style.',
    probe: 'the statement in tried.class_def_style with a fill / color'
  },
  html_label: {
    how: "HTML inside a label, such as <span style='color:#C00'>text</span>.",
    probe: "<span style='background:..'> around one label"
  },
  diagram_config: {
    how:
      'Settings of one diagram type (spacing, sizes). Write them in the front matter config. The request ' +
      'mermaid_config accepts only request_fields.mermaid_config.accepted_keys; other sections are ignored there.',
    probe: 'the keys in tried.diagram_config, written in the front matter config'
  }
}

function typesWhereRecipeWorks(part: 'corner_radius' | 'line_width'): string[] {
  return Object.entries(STYLING_SUPPORT)
    .filter(([, entry]) => entry.recipe[part] === 'works')
    .map(([keyword]) => keyword)
}

export function describeStyling(): Record<string, unknown> {
  return {
    how_to_read:
      'by_diagram_type is keyed by the keyword on the first line of the diagram. A keyword that is not there may ' +
      'be in aliases (for example graph -> flowchart): read the row it points to, it was measured to give the ' +
      'same results. Keywords are case-sensitive, with two exceptions that Mermaid reads in any letter case: ' +
      'ishikawa-beta / ishikawa (Ishikawa-beta, ISHIKAWA, ...) and the part after "requirement" in ' +
      'requirementDiagram (requirementdiagram, ...); compare those without regard to case. ' +
      'works = the probe changed the ' +
      'picture; no_effect = drawn but nothing changed; rejected = the diagram was not drawn with it; ' +
      'not_available = Mermaid has no such setting for this type. Each result is for the probe that was tried, ' +
      'not for every possible setting.',
    measured_with: STYLING_SUPPORT_MEASURED_WITH,
    tools: TOOL_GUIDE,
    aliases: STYLING_SUPPORT_ALIASES,
    by_diagram_type: STYLING_SUPPORT
  }
}

export function describeRoundedCornersRecipe(): Record<string, unknown> {
  return {
    how:
      'Set themeCSS to theme_css with your numbers in place of {radius} and {line_width} (CSS px). ' +
      'The API applies no look by itself; choose the numbers for the place the image is used.',
    theme_css: roundedCornersThemeCss('{radius}', '{line_width}'),
    example: roundedCornersThemeCss(EXAMPLE_RADIUS_PX, EXAMPLE_LINE_WIDTH_PX),
    corner_radius_works_on: typesWhereRecipeWorks('corner_radius'),
    line_width_works_on: typesWhereRecipeWorks('line_width'),
    notes: [
      'The lists use the keyword on the first line of the diagram; for another keyword of the same type see styling.aliases.',
      'Diagram types in neither list: the selectors match nothing there, so corners and lines stay as they are ' +
        '(no error, no warning). The picture can still change slightly, for the reason in the last note.',
      'flowchart: [text] boxes and (text) rounded boxes get the same radius and look the same; ([text]) stadium shapes do not change.',
      'C4Context: the body of a Person has a large radius by default; the given radius replaces it.',
      'A radius near half the height of a box turns it into a pill; low boxes (state diagram) reach that first.',
      'Any themeCSS (request or front matter), even one that matches nothing, replaces the server default themeCSS. ' +
        'In the PNGs measured this alone changed the rim (about 1px) of edge label backgrounds in flowchart, ' +
        'classDiagram, stateDiagram-v2, erDiagram and requirementDiagram; no text was clipped. So requirementDiagram, ' +
        'which is in neither list, is still drawn slightly differently when the recipe is sent.'
    ]
  }
}
