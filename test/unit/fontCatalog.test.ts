import { afterEach, describe, expect, test } from 'vitest'

import {
  findMissingFontFamilies,
  listInstalledFontFamilies,
  parseFcList,
  setInstalledFontFamilies
} from '../../src/renderer/fontCatalog.js'

afterEach(() => setInstalledFontFamilies([]))

describe('fontCatalog', () => {
  test('parses fc-list output, including localized names', () => {
    expect(parseFcList('Noto Sans CJK JP,Noto Sans CJK JP Regular\nLiberation Sans\n\n')).toEqual([
      'Noto Sans CJK JP',
      'Noto Sans CJK JP Regular',
      'Liberation Sans'
    ])
  })

  test('reports only fonts that are neither installed nor generic (case-insensitive)', () => {
    setInstalledFontFamilies(['Noto Sans CJK JP', 'Liberation Sans'])
    const missing = findMissingFontFamilies([
      { family: 'noto sans cjk jp', field: 'code' },
      { family: 'sans-serif', field: 'code' },
      { family: 'Comic Foo', field: 'code' }
    ])
    expect(missing).toEqual([{ family: 'Comic Foo', field: 'code' }])
  })

  test('skips the check when the list is empty (fc-list missing)', () => {
    setInstalledFontFamilies([])
    expect(findMissingFontFamilies([{ family: 'Comic Foo', field: 'code' }])).toEqual([])
  })

  test('lists installed fonts sorted and without duplicates', () => {
    setInstalledFontFamilies(['b', 'a', 'b'])
    expect(listInstalledFontFamilies()).toEqual(['a', 'b'])
  })
})
