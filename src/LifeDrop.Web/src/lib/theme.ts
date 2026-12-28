// دو محور تم پنل (plan 5.144): پالت (current | pine) و حالت (light | dark | system). «system» روشن یا تاریک بودن دستگاه را دنبال می‌کند.
// مقدار در مرورگر ذخیره می‌شود و روی <html> به شکل data-palette و data-mode اعمال می‌شود (index.css).

export type Palette = 'current' | 'pine'
export type Mode = 'light' | 'dark' | 'system'
export type Theme = { palette: Palette; mode: Mode }

export const themes: Theme[] = [
  { palette: 'current', mode: 'light' },
  { palette: 'current', mode: 'dark' },
  { palette: 'current', mode: 'system' },
  { palette: 'pine', mode: 'light' },
  { palette: 'pine', mode: 'dark' },
  { palette: 'pine', mode: 'system' },
]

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

/** Follows the device while the stored choice is "system"; called once when the panel starts. */
export function followDevice(): void {
  deviceDark()?.addEventListener('change', () => {
    const theme = storedTheme()
    if (theme.mode === 'system') applyTheme(theme)
  })
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.palette = theme.palette
  document.documentElement.dataset.mode = theme.mode === 'system' ? (deviceDark()?.matches ? 'dark' : 'light') : theme.mode
}
