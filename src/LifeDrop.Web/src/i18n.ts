import { createContext, useContext } from 'react'
import strings from '../../../i18n/strings.json'

// Languages of the panel and the app (plan step 1.21, PRD §13). Sorani Kurdish is the default; Kurdish, Arabic
// and Persian are right-to-left, English and Turkish left-to-right. Texts live in i18n/strings.json at the repository root, shared with the mobile app.
export type Lang = 'ckb' | 'ar' | 'en' | 'tr' | 'fa'
export type TextKey = keyof typeof strings

export const languages: { code: Lang; name: string }[] = [
  { code: 'ckb', name: 'کوردی' },
  { code: 'ar', name: 'العربية' },
  { code: 'en', name: 'English' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'fa', name: 'فارسی' },
]
export const defaultLang: Lang = 'ckb'
export const isRtl = (lang: Lang) => lang !== 'en' && lang !== 'tr'

// The active language for t(); set by I18nProvider before its children render.
let current: Lang = defaultLang

// Industry profile of the company (plan step 4.3): a text "key@food" replaces "key" for a food distributor.
let profile = ''

export function setCurrentProfile(next: string) {
  profile = next
}

// The company's own wording (plan step 4.48), sent by the server before sign-in: text key -> language -> text. It wins over the built-in text of that key in that language.
export type TextOverrides = Record<string, Partial<Record<Lang, string>>>
let overrides: TextOverrides = {}

export function setTextOverrides(next: TextOverrides | null | undefined) {
  overrides = next ?? {}
}

/** Every text key of the product (the "@profile" variants are not texts of their own). */
export const textKeys = (Object.keys(strings) as TextKey[]).filter((key) => !key.includes('@'))

/** The built-in text of a key for this company's kind of business, ignoring its own wording. */
export function builtInText(key: TextKey, lang: Lang): string {
  const special = profile ? (strings as Record<string, unknown>)[`${key}@${profile}`] : undefined
  const entry = (special ?? strings[key]) as Record<Lang, string>
  return entry[lang] || entry.en
}

/** For a word that comes from the server and may be newer than this panel. */
export const hasText = (key: string): key is TextKey => key in strings

export function t(key: TextKey, vars: Record<string, string | number> = {}, lang: Lang = current): string {
  const own = overrides[key]?.[lang]?.trim()
  if (own) return own.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match))
  const special = profile ? (strings as Record<string, unknown>)[`${key}@${profile}`] : undefined
  const entry = (special ?? strings[key]) as Record<Lang, string>
  return (entry[lang] || entry.en).replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match))
}

export function setCurrentLang(lang: Lang) {
  current = lang
}

export const currentLang = (): Lang => current

export const storageKey = 'lifedrop.lang'

export function storedLang(): Lang {
  try {
    const value = localStorage.getItem(storageKey)
    return languages.some((l) => l.code === value) ? (value as Lang) : defaultLang
  } catch {
    return defaultLang
  }
}

export const LangContext = createContext<{ lang: Lang; setLang: (lang: Lang) => void }>({ lang: defaultLang, setLang: () => {} })

// Components that call this re-render, with everything they render, when the language changes.
export const useLang = () => useContext(LangContext)
