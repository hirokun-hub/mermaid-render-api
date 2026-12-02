/**
 * A7: a font that is not installed gives font_not_installed.
 * Run against the container: the font list only exists there.
 */
import { describe, expect, test } from 'vitest'

import { postRender } from './helpers.js'

const withFont = (family: string) =>
  `---\nconfig:\n  themeVariables:\n    fontFamily: "${family}"\n---\nflowchart LR\n  A --> B`

describe('A7 missing font warning', () => {
  test('an unknown font in the front matter is reported with its name', async () => {
    const res = await postRender({ code: withFont('No Such Font Gothic'), format: 'svg' })
    expect(res.status).toBe(200)
    expect(res.warnings).toContainEqual(
      expect.objectContaining({
        code: 'font_not_installed',
        field: 'code',
        value: 'No Such Font Gothic'
      })
    )
  })

  test.each(['Noto Sans CJK JP', 'sans-serif'])('no warning for %s', async (family) => {
    const res = await postRender({ code: withFont(family), format: 'svg' })
    expect(res.status).toBe(200)
    expect(res.warnings.filter((w) => w.code === 'font_not_installed')).toEqual([])
  })
})
