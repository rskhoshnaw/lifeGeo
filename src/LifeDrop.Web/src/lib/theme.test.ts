import { describe, expect, it, vi } from 'vitest'
import { applyTheme, followDevice, parseTheme, themeChoices, themeKey, themes, themeStorageKey } from './theme.ts'

describe('theme', () => {
  it('keeps the four combinations and round-trips them', () => {
    expect(themes).toHaveLength(4)
    for (const theme of themes) expect(parseTheme(themeKey(theme))).toEqual(theme)
  })

  it('falls back to current light for unknown or missing values', () => {
    expect(parseTheme(null)).toEqual({ palette: 'current', mode: 'light' })
    expect(parseTheme('whatever')).toEqual({ palette: 'current', mode: 'light' })
  })

  it('System takes light or dark from the device and follows it when it changes', () => {
    for (const theme of themeChoices) expect(parseTheme(themeKey(theme))).toEqual(theme)
    let changed = () => {}
    const device = { matches: false, addEventListener: (_: string, listener: () => void) => { changed = listener } }
    vi.stubGlobal('matchMedia', () => device)
    localStorage.setItem(themeStorageKey, 'pine-system')
    applyTheme(parseTheme('pine-system'))
    expect(document.documentElement.dataset).toMatchObject({ palette: 'pine', mode: 'light' })
    followDevice()
    device.matches = true
    changed()
    expect(document.documentElement.dataset.mode).toBe('dark')
    // A fixed choice does not move with the device.
    localStorage.setItem(themeStorageKey, 'pine-light')
    applyTheme(parseTheme('pine-light'))
    changed()
    expect(document.documentElement.dataset.mode).toBe('light')
    localStorage.clear()
    vi.unstubAllGlobals()
  })
})
