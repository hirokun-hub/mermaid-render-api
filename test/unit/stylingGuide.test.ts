import { describe, expect, test } from 'vitest'

import {
  cornerRadiusThemeCss,
  describeRoundedCornersRecipe,
  describeStyling,
  lineWidthThemeCss,
  STYLING_TOOL_KEYS,
  type StylingSupportEntry
} from '../../src/server/stylingGuide.js'
import { STYLING_SUPPORT, STYLING_SUPPORT_ALIASES } from '../../src/server/stylingSupportTable.js'

const OUTCOMES = ['works', 'no_effect', 'rejected', 'not_available']

describe('styling guide (GET /capabilities)', () => {
  test('the measured table has every tool for every diagram type', () => {
    const entries = Object.entries(STYLING_SUPPORT)
    expect(entries.length).toBeGreaterThanOrEqual(30)
    for (const [keyword, entry] of entries) {
      for (const tool of STYLING_TOOL_KEYS) {
        expect(OUTCOMES, `${keyword}.${tool}`).toContain(entry.tools[tool])
      }
      expect(OUTCOMES).toContain(entry.recipe.corner_radius)
      expect(OUTCOMES).toContain(entry.recipe.line_width)
      expect(entry.tried.class_def_style).not.toBe('')
    }
  })

  test('a diagram type without a config section says so instead of naming keys', () => {
    for (const entry of Object.values(STYLING_SUPPORT)) {
      const hasKeys = entry.tried.diagram_config !== null
      expect(entry.tools.diagram_config === 'not_available').toBe(!hasKeys)
    }
  })

  test('an alias points to a row and is not a row itself', () => {
    expect(STYLING_SUPPORT_ALIASES.graph).toBe('flowchart')
    for (const [alias, keyword] of Object.entries(STYLING_SUPPORT_ALIASES)) {
      expect(Object.keys(STYLING_SUPPORT), alias).toContain(keyword)
      expect(Object.keys(STYLING_SUPPORT), alias).not.toContain(alias)
    }
  })

  test('styling describes every tool and publishes the table as is', () => {
    const styling = describeStyling() as {
      how_to_read: string
      tools: Record<string, { how: string; probe: string }>
      aliases: Record<string, string>
      by_diagram_type: Record<string, StylingSupportEntry>
      measured_with: Record<string, string | null>
    }
    expect(Object.keys(styling.tools)).toEqual([...STYLING_TOOL_KEYS])
    expect(styling.by_diagram_type).toBe(STYLING_SUPPORT)
    expect(styling.aliases).toBe(STYLING_SUPPORT_ALIASES)
    expect(styling.how_to_read).toContain('aliases')
    expect(styling.measured_with.mermaid).toMatch(/^\d+\.\d+\.\d+$/)
  })

  test('the recipe keeps the numbers open and lists only the types where it was measured to work', () => {
    const recipe = describeRoundedCornersRecipe() as {
      theme_css: string
      example: string
      corner_radius_works_on: string[]
      line_width_works_on: string[]
    }
    expect(recipe.theme_css).toContain('rx: {radius}px')
    expect(recipe.theme_css).toContain('stroke-width: {line_width}px')
    expect(recipe.example).toBe(`${cornerRadiusThemeCss('6')} ${lineWidthThemeCss('2')}`)

    const works = (part: 'corner_radius' | 'line_width') =>
      Object.keys(STYLING_SUPPORT).filter((keyword) => STYLING_SUPPORT[keyword].recipe[part] === 'works')
    expect(recipe.corner_radius_works_on).toEqual(works('corner_radius'))
    expect(recipe.line_width_works_on).toEqual(works('line_width'))
    expect(recipe.corner_radius_works_on).toContain('flowchart')
    expect(recipe.corner_radius_works_on).not.toContain('classDiagram')
  })
})
