import { describe, expect, it } from 'vitest'
import { parseTheme, themeKey, themes } from './theme.ts'

describe('theme', () => {
  it('keeps both palettes in light, dark and as the device, and round-trips them', () => {
    expect(themes).toHaveLength(6)
    for (const theme of themes) expect(parseTheme(themeKey(theme))).toEqual(theme)
  })

  it('falls back to current light for unknown or missing values', () => {
    expect(parseTheme(null)).toEqual({ palette: 'current', mode: 'light' })
    expect(parseTheme('whatever')).toEqual({ palette: 'current', mode: 'light' })
  })
})
