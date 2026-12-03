import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

import type { Express, Request, Response } from 'express'

import {
  BEAUTIFUL_DEFAULTS,
  BODY_LIMIT_BYTES,
  DEFAULT_FORMAT,
  DEFAULT_PNG_SCALE,
  DEFAULT_TIMEOUT_MS,
  MAX_CODE_SIZE,
  MAX_PNG_PIXELS,
  MAX_PNG_SCALE,
  MAX_THEME_CSS_LENGTH,
  MAX_TIMEOUT_MS,
  MIN_PNG_SCALE,
  MIN_TIMEOUT_MS,
  SERVER_LOCKED_SETTINGS,
  SUPPORTED_FORMATS,
  THEME_CSS_FORBIDDEN_PATTERNS
} from '../config.js'
import { listInstalledFontFamilies } from '../renderer/fontCatalog.js'
import {
  BACKGROUND_COLOR_TRANSPARENT,
  DEFAULT_HIDE_TITLE,
  DEFAULT_POST_PROCESS,
  ELK_SCHEMA,
  LAYOUT_VALUES,
  MERMAID_CONFIG_KEYS
} from '../validation/inputValidator.js'
import { generateRequestId } from '../utils/requestId.js'
import { describeRoundedCornersRecipe, describeStyling } from './stylingGuide.js'
import { WarningCode } from '../utils/warnings.js'

/**
 * GET /capabilities: the entry point an AI reads to learn what it can ask for.
 * Fields, defaults and limits come from the same constants the validator uses
 * (nothing is copied by hand). It returns no addresses, paths or env values.
 */

const require = createRequire(import.meta.url)

/** Reads a dependency's version, also when its package.json is not exported. */
function packageVersion(name: string): string | null {
  try {
    return (require(`${name}/package.json`) as { version?: string }).version ?? null
  } catch {
    // package.json is not exported: find it from the entry point
  }
  try {
    let dir = dirname(require.resolve(name))
    for (let depth = 0; depth < 5; depth += 1) {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
          name?: string
          version?: string
        }
        if (pkg.name === name) return pkg.version ?? null
      } catch {
        // keep walking up
      }
      dir = dirname(dir)
    }
  } catch {
    // not installed
  }
  return null
}

const VERSIONS = {
  mermaid: packageVersion('mermaid'),
  mermaid_cli: packageVersion('@mermaid-js/mermaid-cli'),
  layout_elk: packageVersion('@mermaid-js/layout-elk')
}

export function buildCapabilities(): Record<string, unknown> {
  return {
    request_fields: {
      code: {
        type: 'string',
        required: true,
        description: 'Mermaid diagram code.',
        max_bytes: MAX_CODE_SIZE
      },
      format: {
        type: 'string',
        default: DEFAULT_FORMAT,
        accepted: [...SUPPORTED_FORMATS],
        description: 'Output format. The response body is the image itself.'
      },
      timeout_ms: {
        type: 'integer',
        default: DEFAULT_TIMEOUT_MS,
        min: MIN_TIMEOUT_MS,
        max: MAX_TIMEOUT_MS,
        description: 'Render timeout. For PNG it covers measuring the diagram and taking the image.'
      },
      scale: {
        type: 'integer',
        default: DEFAULT_PNG_SCALE,
        min: MIN_PNG_SCALE,
        max: MAX_PNG_SCALE,
        applies_to: ['png'],
        description:
          'PNG pixels per CSS px. The PNG is the diagram size x scale (not shrunk). ' +
          'If that exceeds limits.max_png_pixels a smaller scale is used and png_scale_reduced is returned.'
      },
      hide_title: {
        type: 'boolean',
        default: DEFAULT_HIDE_TITLE,
        applies_to: ['svg', 'png'],
        description:
          'Removes the top-level front matter title before drawing, so the title band is not drawn. ' +
          'Only `title: ...` on its own line (plain, quoted, or | / > block) is handled; other forms are kept ' +
          'and hide_title_unsupported_format is returned.'
      },
      background_color: {
        type: 'string',
        default: BACKGROUND_COLOR_TRANSPARENT,
        accepted: [BACKGROUND_COLOR_TRANSPARENT, '#RRGGBB'],
        applies_to: ['svg', 'png'],
        description: 'Background of the image. Anything else is rejected with 400.'
      },
      mermaid_config: {
        type: 'object',
        accepted_keys: MERMAID_CONFIG_KEYS,
        locked_keys: Object.keys(SERVER_LOCKED_SETTINGS).concat('secure'),
        theme_css_max_length: MAX_THEME_CSS_LENGTH,
        theme_css_forbidden_patterns: [...THEME_CSS_FORBIDDEN_PATTERNS],
        layout: { accepted: [...LAYOUT_VALUES] },
        elk: describeElkOptions(),
        description:
          'Mermaid settings. Unknown top-level keys and unknown elk keys are ignored with unknown_key. ' +
          'Locked keys are ignored with locked_setting_override_ignored. A themeCSS in this request field that is ' +
          'too long or has a forbidden pattern is rejected with 400 (not a warning). A themeCSS written in the ' +
          'diagram itself (front matter config) is not checked for length or for these patterns.'
      },
      post_process: {
        type: 'object',
        default: { ...DEFAULT_POST_PROCESS },
        applies_to: ['svg'],
        description: 'SVG only: rewrite_ids (unique root id) and strip_max_width (fixed-width SVG).'
      }
    },
    config_sources: {
      places: [
        'request: mermaid_config',
        'diagram: front matter `config:` or %%{init: ...}%% in code'
      ],
      precedence:
        'When the same setting is written in both places, the diagram (front matter / %%{init}%%) wins ' +
        '(measured with theme, themeVariables.fontSize and flowchart.nodeSpacing).',
      notes: [
        'Color themeVariables (such as primaryColor) written in the diagram take effect only when `theme` is ' +
          'also written in the diagram; otherwise the request value (or the default) is used.',
        'Locked settings cannot be changed from either place.'
      ]
    },
    response_headers: {
      'X-Diagram-Width': 'Diagram width in CSS px (SVG viewBox), one decimal. SVG and PNG.',
      'X-Diagram-Height': 'Diagram height in CSS px (SVG viewBox), one decimal. SVG and PNG.',
      'X-Image-Width': 'PNG width in pixels. PNG only.',
      'X-Image-Height': 'PNG height in pixels. PNG only.',
      'X-Image-Scale':
        'Scale actually used for the PNG (up to 3 decimals). Differs from the request when reduced. PNG only.',
      'X-Render-Warnings':
        'JSON array (ASCII only) of {code, field, message, hint, value?}; [] when none. ' +
        'At most 10 entries / 4096 bytes; a final warnings_truncated entry tells how many were omitted.',
      'X-Request-Id': 'Request id.'
    },
    limits: {
      max_body_bytes: BODY_LIMIT_BYTES,
      max_code_bytes: MAX_CODE_SIZE,
      max_text_size: SERVER_LOCKED_SETTINGS.maxTextSize,
      max_edges: SERVER_LOCKED_SETTINGS.maxEdges,
      timeout_ms: { min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS, default: DEFAULT_TIMEOUT_MS },
      scale: { min: MIN_PNG_SCALE, max: MAX_PNG_SCALE, default: DEFAULT_PNG_SCALE },
      max_png_pixels: MAX_PNG_PIXELS
    },
    defaults: {
      theme: BEAUTIFUL_DEFAULTS.theme,
      font_family: BEAUTIFUL_DEFAULTS.themeVariables?.fontFamily,
      flowchart: { ...BEAUTIFUL_DEFAULTS.flowchart },
      html_labels: BEAUTIFUL_DEFAULTS.htmlLabels,
      background: BACKGROUND_COLOR_TRANSPARENT,
      title: 'drawn when the front matter has one (hide_title: false)',
      png_scale: DEFAULT_PNG_SCALE,
      svg_width: '100% with max-width of the diagram width (flowchart.useMaxWidth: true)'
    },
    fonts: listInstalledFontFamilies(),
    warnings: describeWarnings(),
    recipes: {
      equal_box_size: {
        flowchart:
          "Give every label in the same column the same size: <div style='width:250px;height:50px'>...</div>. " +
          'Add display:flex;align-items:center to center the content vertically.',
        state_and_sequence: 'Use the same label length or <br> line breaks; there is no size option.',
        class: 'Not possible (see limitations).',
        er: 'Not possible with minEntityWidth (see limitations).'
      },
      icons: {
        how:
          "Embed a data: image in an HTML label and fix its size with style: <img src='data:image/png;base64,...' " +
          "style='width:38px;height:38px;object-fit:contain'>. width/height attributes alone stretch the image.",
        limits: {
          max_code_bytes: MAX_CODE_SIZE,
          max_body_bytes: BODY_LIMIT_BYTES
        },
        tips: [
          'Encode icons at 2x the shown size at most.',
          'Reduce colors (for example 24 colors) to make the PNG smaller.',
          'Reuse the same icon sparingly or split the diagram when the code grows.'
        ]
      },
      elk: {
        how: 'Set mermaid_config.layout to "elk", or write `layout: elk` in the front matter config.',
        options: describeElkOptions()
      },
      slide_ready_png: {
        how: 'Request format png with hide_title: true and background_color: "#FFFFFF"; read X-Diagram-* to place it.'
      },
      rounded_corners_and_line_width: describeRoundedCornersRecipe()
    },
    styling: describeStyling(),
    limitations: [
      'ELK spacing (nodeSpacing / rankSpacing) has no effect; the ELK layout uses fixed spacing.',
      // Mermaid 11.17.2 + layout-elk 0.2.3 copy the mindmap's empty x/y into ELK, which then fails (500). Upstream issue.
      'Mindmaps cannot use the ELK layout (layout: elk returns render_error 500); use the default layout.',
      'Class diagram boxes cannot be made the same size.',
      'ER diagram boxes do not line up with minEntityWidth.',
      'Nodes cannot be placed at fixed positions.',
      'Only installed fonts are drawn (see fonts); other names fall back and return font_not_installed.',
      'hide_title only edits `title:` written on its own line in the front matter.',
      'When the server runs in CLI mode, mermaid_config.layout, mermaid_config.elk and background_color are ignored (option_ignored_in_cli_mode).'
    ],
    versions: VERSIONS
  }
}

function describeElkOptions(): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(ELK_SCHEMA).map(([key, node]) => [
      key,
      node.values ? { type: 'string', accepted: [...node.values] } : { type: node.kind }
    ])
  )
}

/**
 * Written to the server log only. A themeCSS with a forbidden pattern fails
 * with 400, so its code never reaches X-Render-Warnings and is not listed.
 */
const LOG_ONLY_WARNINGS = new Set<WarningCode>([WarningCode.ThemeCssRejected])

function describeWarnings(): Array<Record<string, string>> {
  const meaning: Record<WarningCode, [string, string]> = {
    [WarningCode.PngScaleReduced]: [
      'The PNG would exceed max_png_pixels, so a smaller scale was used (value: "requested->applied").',
      'Use as is, lower scale, split the diagram, or use svg.'
    ],
    [WarningCode.OptionIgnoredInCliMode]: [
      'The server runs in CLI mode and ignored this option.',
      'Write the setting in the diagram, or use a server in the default mode.'
    ],
    [WarningCode.HideTitleUnsupportedFormat]: [
      'hide_title could not safely edit this front matter, so the title was kept.',
      'Write `title: ...` on its own line in the front matter.'
    ],
    [WarningCode.HideTitleNoEffect]: [
      'hide_title was set but there was no top-level front matter title.',
      'Remove hide_title or add a title.'
    ],
    [WarningCode.FontNotInstalled]: [
      'The font is not installed; a fallback font is used (value: font name).',
      'Use a font from fonts.'
    ],
    [WarningCode.LockedSettingOverrideIgnored]: [
      'A setting fixed by the server was ignored.',
      'Remove it.'
    ],
    [WarningCode.ThemeCssRejected]: ['themeCSS has a forbidden pattern.', 'Remove the pattern.'],
    [WarningCode.PrototypePollutionAttempt]: ['A dangerous key was removed.', 'Remove it.'],
    [WarningCode.SvgOnlyOptionInPng]: [
      'An SVG-only option was ignored for PNG.',
      'Remove it or request svg.'
    ],
    [WarningCode.ScaleIgnoredForSvg]: ['scale was ignored for SVG.', 'Remove scale or request png.'],
    [WarningCode.UnknownKey]: ['An unknown setting was ignored.', 'Check the field name.']
  }
  const entries: Array<Record<string, string>> = Object.values(WarningCode)
    .filter((code) => !LOG_ONLY_WARNINGS.has(code))
    .map((code) => ({
      code,
      meaning: meaning[code][0],
      fix: meaning[code][1]
    }))
  entries.push({
    code: 'warnings_truncated',
    meaning: 'Some warnings were omitted from X-Render-Warnings (value: how many).',
    fix: 'Fix the listed warnings and send again.'
  })
  return entries
}

export function registerCapabilitiesRoute(app: Express): void {
  app.get('/capabilities', (_req: Request, res: Response) => {
    res
      .status(200)
      .set('X-Request-Id', generateRequestId())
      .json(buildCapabilities())
  })
}
