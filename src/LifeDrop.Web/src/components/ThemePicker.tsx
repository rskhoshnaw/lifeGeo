import { useState } from 'react'
import { t, type TextKey } from '../i18n.ts'
import { applyTheme, storedTheme, themeKey, themeStorageKey, themes, type Theme } from '../lib/theme.ts'

const labelKeys: Record<string, TextKey> = {
  'current-light': 'web.theme.currentLight',
  'current-dark': 'web.theme.currentDark',
  'current-system': 'web.theme.currentSystem',
  'pine-light': 'web.theme.pineLight',
  'pine-dark': 'web.theme.pineDark',
  'pine-system': 'web.theme.pineSystem',
}

// انتخاب تم پنل؛ انتخاب کاربر در همین مرورگر می‌ماند.
export function ThemePicker() {
  const [theme, setTheme] = useState<Theme>(storedTheme)

  function change(key: string) {
    const next = themes.find((item) => themeKey(item) === key) ?? themes[0]
    try {
      localStorage.setItem(themeStorageKey, themeKey(next))
    } catch {
      // The choice still applies to this visit.
    }
    applyTheme(next)
    setTheme(next)
  }

  return (
    <select aria-label={t('web.theme')} className="rounded border px-1 py-1 text-sm" value={themeKey(theme)} onChange={(e) => change(e.target.value)}>
      {themes.map((item) => (
        <option key={themeKey(item)} value={themeKey(item)}>
          {t(labelKeys[themeKey(item)])}
        </option>
      ))}
    </select>
  )
}
