import '@testing-library/jest-dom/vitest'
import { setCurrentLang } from './i18n.ts'
import { dismissAsk } from './components/ask.tsx'

// Tests read the English texts; the default language (Sorani Kurdish) is covered in i18n.test.tsx.
beforeEach(() => {
  localStorage.setItem('lifedrop.lang', 'en')
  setCurrentLang('en')
})

// A question a test left open stands outside the rendered tree, so it is closed here.
afterEach(() => dismissAsk())

// The address holds the open page, and all tests of a file share one window.
afterEach(() => window.history.replaceState(null, '', window.location.pathname))
