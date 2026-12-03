/**
 * A9: GET /capabilities tells which ways of changing the look reach which
 * diagram type, and that table matches what the server really draws.
 * Every type is measured again with the same probes that wrote the table.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import type { StylingSupportEntry } from '../../src/server/stylingGuide.js'
import { ImageInspector } from '../helpers/imageInspect.js'
import {
  listAliasKeywords,
  listProbeTypeIds,
  measureType,
  readKeyword,
  sameOutcomes,
  type PostRender
} from '../helpers/stylingProbe.js'
import { baseUrl, postRender } from './helpers.js'

interface StylingCapabilities {
  request_fields: {
    mermaid_config: { theme_css_forbidden_patterns: string[]; theme_css_max_length: number; description: string }
  }
  recipes: {
    rounded_corners_and_line_width: {
      theme_css: string
      example: string
      corner_radius_works_on: string[]
      line_width_works_on: string[]
      notes: string[]
    }
  }
  styling: {
    how_to_read: string
    tools: Record<string, { how: string; probe: string }>
    aliases: Record<string, string>
    by_diagram_type: Record<string, StylingSupportEntry>
    measured_with: Record<string, string | null>
  }
  warnings: Array<{ code: string }>
  versions: Record<string, string | null>
}

async function getCapabilities(): Promise<StylingCapabilities> {
  return (await (await fetch(`${baseUrl()}/capabilities`)).json()) as StylingCapabilities
}

/** Every other first-line keyword with the sample type it is drawn from. */
const ALIASES = listProbeTypeIds().flatMap((typeId) =>
  listAliasKeywords(typeId).map((alias) => ({ alias, typeId, keyword: readKeyword(typeId) }))
)

/** A themeCSS that matches no part of any diagram. */
const NO_OP_THEME_CSS = '.styling-probe-none { fill: red; }'

const post: PostRender = async (body) => {
  const res = await postRender(body)
  const size = (name: string) => (res.status === 200 ? Number(res.headers.get(name)) : null)
  return {
    status: res.status,
    body: res.body,
    diagramWidth: size('x-diagram-width'),
    diagramHeight: size('x-diagram-height')
  }
}

describe('A9 styling support', () => {
  let inspector: ImageInspector
  let capabilities: StylingCapabilities

  /** Differing pixels of the PNG drawn with `css`, against a themeCSS that matches nothing and against none. */
  async function compareWithRecipe(
    code: string,
    css: string
  ): Promise<{ againstNoOpThemeCss: number; againstNoThemeCss: number }> {
    const draw = (mermaidConfig?: Record<string, unknown>) =>
      postRender({ code, format: 'png', scale: 2, ...(mermaidConfig ? { mermaid_config: mermaidConfig } : {}) })
    const [withRecipe, withNoOp, withNone] = [
      await draw({ themeCSS: css }),
      await draw({ themeCSS: NO_OP_THEME_CSS }),
      await draw()
    ]
    expect([withRecipe.status, withNoOp.status, withNone.status]).toEqual([200, 200, 200])
    expect(withRecipe.warnings).toEqual([])
    return {
      againstNoOpThemeCss: (await inspector.diffPngs(withNoOp.body, withRecipe.body)).differing,
      againstNoThemeCss: (await inspector.diffPngs(withNone.body, withRecipe.body)).differing
    }
  }

  beforeAll(async () => {
    inspector = await ImageInspector.launch()
    capabilities = await getCapabilities()
  })

  afterAll(async () => {
    await inspector.close()
  })

  test('the table covers every sample type and was measured with the running Mermaid', () => {
    const keywords = listProbeTypeIds().map(readKeyword)
    const { aliases, by_diagram_type: rows } = capabilities.styling
    // Every other first-line keyword is either an alias of a row or a row of its own, never both.
    const ownRows = ALIASES.map((a) => a.alias).filter((alias) => !(alias in aliases))
    expect(Object.keys(rows).sort()).toEqual([...keywords, ...ownRows].sort())
    for (const target of Object.values(aliases)) expect(keywords).toContain(target)
    // Keywords an author is likely to write instead of the main one.
    expect(aliases).toMatchObject({
      graph: 'flowchart',
      'classDiagram-v2': 'classDiagram',
      C4Container: 'C4Context'
    })
    // Spellings Mermaid reads in another letter case lead to the same row.
    expect(aliases).toMatchObject({
      'Ishikawa-beta': 'ishikawa-beta',
      Ishikawa: 'ishikawa-beta',
      requirementdiagram: 'requirementDiagram'
    })
    // ELK lays the boxes out itself, so the flowchart spacing settings do not reach it.
    expect(ownRows).toEqual(['flowchart-elk'])
    expect(rows['flowchart-elk'].tools.diagram_config).toBe('no_effect')
    expect(rows.flowchart.tools.diagram_config).toBe('works')
    expect(Object.keys(capabilities.styling.tools)).toEqual([
      'theme_variables',
      'theme_css',
      'class_def_style',
      'html_label',
      'diagram_config'
    ])
    expect(capabilities.styling.measured_with).toEqual(capabilities.versions)
  })

  test.each(listProbeTypeIds())('%s: the published results match a fresh measurement', async (typeId) => {
    const measured = await measureType(typeId, post, inspector)
    expect(capabilities.styling.by_diagram_type[measured.keyword], JSON.stringify(measured.detail)).toEqual(
      measured.entry
    )
  })

  test.each(ALIASES)('$alias: drawn, and the entry point leads to results that match a fresh measurement', async (a) => {
    const measured = await measureType(a.typeId, post, inspector, a.alias)
    const { aliases, by_diagram_type: rows } = capabilities.styling
    const detail = JSON.stringify(measured.detail)
    if (a.alias in aliases) {
      expect(aliases[a.alias], detail).toBe(a.keyword)
      expect(sameOutcomes(rows[a.keyword], measured.entry), detail).toBe(true)
      return
    }
    expect(rows[a.alias], detail).toEqual(measured.entry)
    // A row of its own is only for a keyword that differs from the main one.
    expect(sameOutcomes(rows[a.keyword], measured.entry), detail).toBe(false)
  })

  test('letter case: only the keywords the entry point names are read in any case', async () => {
    expect(capabilities.styling.how_to_read).toMatch(/case-sensitive, with two exceptions/)
    const firstWordAs = (typeId: string, keyword: string) =>
      readFileSync(join(process.cwd(), `test/fixtures/render-catalog/types/${typeId}.mmd`), 'utf8').replace(
        readKeyword(typeId),
        keyword
      )
    const drawn = async (typeId: string, keyword: string) =>
      (await postRender({ code: firstWordAs(typeId, keyword), format: 'svg' })).status
    // Not in aliases: found by comparing without regard to case, as the entry point says.
    expect(await drawn('ishikawa', 'ISHIKAWA-BETA')).toBe(200)
    expect(await drawn('ishikawa', 'iShIkAwA')).toBe(200)
    expect(await drawn('requirement', 'requirementDIAGRAM')).toBe(200)
    // Everything else is case-sensitive.
    expect(await drawn('requirement', 'RequirementDiagram')).not.toBe(200)
    expect(await drawn('flowchart-v2', 'Flowchart')).not.toBe(200)
    expect(await drawn('pie', 'Pie')).not.toBe(200)
  })

  test('the rounded-corner recipe draws round corners where it says so, and changes nothing elsewhere', async () => {
    const recipe = capabilities.recipes.rounded_corners_and_line_width
    expect(recipe.corner_radius_works_on).toContain('flowchart')
    expect(recipe.corner_radius_works_on).not.toContain('pie')

    const css = recipe.theme_css.replaceAll('{radius}', '6').replaceAll('{line_width}', '2')
    expect(css).toBe(recipe.example)

    const flow = 'flowchart LR\n  A[四角い箱] --> B[四角い箱]'
    const plain = await postRender({ code: flow, format: 'svg' })
    const round = await postRender({ code: flow, format: 'svg', mermaid_config: { themeCSS: css } })
    expect(round.status).toBe(200)
    expect(round.warnings).toEqual([])
    // Mermaid writes the CSS into the SVG without spaces.
    expect(round.text).toMatch(/rx:\s*6px/)
    const changed = await inspector.diffPngs(
      await inspector.rasterizeSvg(plain.text),
      await inspector.rasterizeSvg(round.text)
    )
    expect(changed.differing).toBeGreaterThan(0)

    // Written in the diagram (front matter) it works the same way.
    const inDiagram = await postRender({
      code: `---\nconfig:\n  themeCSS: "${css}"\n---\n${flow}`,
      format: 'svg'
    })
    expect(inDiagram.status).toBe(200)
    expect(inDiagram.text).toMatch(/rx:\s*6px/)

    const pie = 'pie\n  "A" : 60\n  "B" : 40'
    const pieDiff = await compareWithRecipe(pie, css)
    expect(pieDiff.againstNoOpThemeCss).toBe(0)
    expect(pieDiff.againstNoThemeCss).toBe(0)
  })

  test('on a type in neither list the recipe matches nothing, but replacing the default themeCSS still shows', async () => {
    const recipe = capabilities.recipes.rounded_corners_and_line_width
    expect(recipe.corner_radius_works_on).not.toContain('requirementDiagram')
    expect(recipe.line_width_works_on).not.toContain('requirementDiagram')
    // The entry point says so, instead of promising an unchanged picture.
    expect(recipe.notes.join(' ')).toMatch(/replaces the server default themeCSS/)
    expect(recipe.notes.join(' ')).not.toMatch(/drawn unchanged/)

    const requirement = readFileSync(join(process.cwd(), 'test/fixtures/render-catalog/types/requirement.mmd'), 'utf8')
    const diff = await compareWithRecipe(requirement, recipe.example)
    // The recipe's own selectors change nothing ...
    expect(diff.againstNoOpThemeCss).toBe(0)
    // ... but sending any themeCSS does (the rim of edge label backgrounds).
    expect(diff.againstNoThemeCss).toBeGreaterThan(0)
  })

  test('mermaid_config.themeCSS with a forbidden pattern is rejected with 400, as the entry point says', async () => {
    const patterns = capabilities.request_fields.mermaid_config.theme_css_forbidden_patterns
    expect(patterns).toContain('url(')
    const code = 'flowchart LR\n  A --> B'
    for (const pattern of patterns) {
      const res = await postRender({ code, mermaid_config: { themeCSS: `.node rect { fill: red; } /* ${pattern} */` } })
      expect(res.status, pattern).toBe(400)
      expect(JSON.parse(res.text)).toMatchObject({
        error_field: 'mermaid_config.themeCSS',
        error_constraint: 'forbidden_pattern'
      })
    }
    // The code is for the server log only, so the entry point does not list it as a warning.
    expect(capabilities.warnings.map((w) => w.code)).not.toContain('theme_css_rejected')
    const tooLong = 'a'.repeat(capabilities.request_fields.mermaid_config.theme_css_max_length + 1)
    const long = await postRender({ code, mermaid_config: { themeCSS: tooLong } })
    expect(long.status).toBe(400)
    expect(JSON.parse(long.text)).toMatchObject({ error_field: 'mermaid_config.themeCSS', error_constraint: 'max_length' })
  })

  test('the check is for the request field only: a themeCSS in the front matter is not checked, as the entry point says', async () => {
    const config = capabilities.request_fields.mermaid_config
    expect(config.description).toMatch(/front matter config\) is not checked/)

    // Harmless CSS, longer than the limit of the request field.
    const filler = ' .styling-probe-none { fill: red; }'.repeat(Math.ceil(config.theme_css_max_length / 30))
    const css = `.node rect { fill: teal; }${filler}`
    expect(css.length).toBeGreaterThan(config.theme_css_max_length)
    const code = 'flowchart LR\n  A --> B'

    const inRequest = await postRender({ code, format: 'svg', mermaid_config: { themeCSS: css } })
    expect(inRequest.status).toBe(400)
    const inDiagram = await postRender({ code: `---\nconfig:\n  themeCSS: "${css}"\n---\n${code}`, format: 'svg' })
    expect(inDiagram.status).toBe(200)
    expect(inDiagram.text).toMatch(/\.node rect\s*\{\s*fill:\s*teal/)
  })
})
