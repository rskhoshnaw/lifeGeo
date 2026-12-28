import { describe, expect, it } from 'vitest'
import { parseTheme, themeKey, themes } from './theme.ts'

describe('theme', () => {
  it('keeps the four combinations and round-trips them', () => {
    expect(themes).toHaveLength(4)
    for (const theme of themes) expect(parseTheme(themeKey(theme))).toEqual(theme)
  })

  it('falls back to current light for unknown or missing values', () => {
    expect(parseTheme(null)).toEqual({ palette: 'current', mode: 'light' })
    expect(parseTheme('whatever')).toEqual({ palette: 'current', mode: 'light' })
  })
})
