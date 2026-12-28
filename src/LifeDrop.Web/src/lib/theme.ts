// دو محور تم پنل (plan 5.144): پالت (current | pine) و حالت (light | dark).
// مقدار در مرورگر ذخیره می‌شود و روی <html> به شکل data-palette و data-mode اعمال می‌شود (index.css).

export type Palette = 'current' | 'pine'
export type Mode = 'light' | 'dark'
export type Theme = { palette: Palette; mode: Mode }

export const themes: Theme[] = [
  { palette: 'current', mode: 'light' },
  { palette: 'current', mode: 'dark' },
  { palette: 'pine', mode: 'light' },
  { palette: 'pine', mode: 'dark' },
]

export const themeStorageKey = 'lifedrop.theme'

export function themeKey(theme: Theme): string {
  return `${theme.palette}-${theme.mode}`
}

// هر مقدار ناشناخته به تم پیش‌فرض (پالت فعلی، روشن) برمی‌گردد.
export function parseTheme(value: string | null): Theme {
  const [palette, mode] = (value ?? '').split('-')
  return { palette: palette === 'pine' ? 'pine' : 'current', mode: mode === 'dark' ? 'dark' : 'light' }
}

export function storedTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(themeStorageKey))
  } catch {
    return parseTheme(null)
  }
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.palette = theme.palette
  document.documentElement.dataset.mode = theme.mode
}
