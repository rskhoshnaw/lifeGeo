// دو محور تم پنل (plan 5.144): پالت (current | pine) و حالت (light | dark | system).
// مقدار در مرورگر ذخیره می‌شود و روی <html> به شکل data-palette و data-mode اعمال می‌شود (index.css).
// «system» یک تم تازه نیست: روشن یا تیرهٔ همان پالت را از تنظیم دستگاه می‌گیرد.

export type Palette = 'current' | 'pine'
export type Mode = 'light' | 'dark' | 'system'
export type Theme = { palette: Palette; mode: Mode }

export const themes: Theme[] = [
  { palette: 'current', mode: 'light' },
  { palette: 'current', mode: 'dark' },
  { palette: 'pine', mode: 'light' },
  { palette: 'pine', mode: 'dark' },
]
export const themeChoices: Theme[] = [...themes, { palette: 'current', mode: 'system' }, { palette: 'pine', mode: 'system' }]

export const themeStorageKey = 'lifedrop.theme'

export function themeKey(theme: Theme): string {
  return `${theme.palette}-${theme.mode}`
}

// هر مقدار ناشناخته به تم پیش‌فرض (پالت فعلی، روشن) برمی‌گردد.
export function parseTheme(value: string | null): Theme {
  const [palette, mode] = (value ?? '').split('-')
  return { palette: palette === 'pine' ? 'pine' : 'current', mode: mode === 'dark' || mode === 'system' ? mode : 'light' }
}

export function storedTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(themeStorageKey))
  } catch {
    return parseTheme(null)
  }
}

const deviceDark = () => (typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null)

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.palette = theme.palette
  document.documentElement.dataset.mode = theme.mode === 'system' ? (deviceDark()?.matches ? 'dark' : 'light') : theme.mode
}

/** The device changed between light and dark (some do it at sunset): a panel on "System" follows at once. */
export function followDevice(): void {
  deviceDark()?.addEventListener('change', () => {
    const theme = storedTheme()
    if (theme.mode === 'system') applyTheme(theme)
  })
}
