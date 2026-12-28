import { t, type TextKey } from '../i18n.ts'
import type { Money } from './dashboardData.ts'
import { csvCell } from './reportCsv.ts'

export const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })

// Each amount is kept together (left-to-right isolate), so a right-to-left sentence does not swap the number and its currency.
export const moneyLine = (list: Money[]) => (list.length === 0 ? '0' : list.map((m) => `\u2066${number(m.total)} ${m.currency}\u2069`).join(' · '))
export const amount = (value: number, currency: string) => `\u2066${number(value)} ${currency}\u2069`

/** The words of the planned tables and forms; the same word names a column and its field. */
export const word = (name: string) => t(`web.planned.f.${name}` as TextKey)

/** The amount of one currency in a list of money; a currency without a row is a real zero. */
export const inCurrency = (list: Money[] | null | undefined, currency: string) => (list ?? []).filter((m) => m.currency === currency).reduce((sum, m) => sum + m.total, 0)

/** The rows of a table as a CSV file that Excel opens with the right letters; a missing value is an empty cell. */
export const tableCsv = (heads: string[], rows: (string | number | null)[][]) => `\ufeff${[heads, ...rows].map((r) => r.map(csvCell).join(',')).join('\n')}\n`

/** Prints the sheet (class "paper") of the page alone, always in the light colours; the browser's dialog also saves it as a PDF. */
export function printPaper() {
  const root = document.documentElement.dataset
  const mode = root.mode
  root.mode = 'light'
  document.body.classList.add('print-paper')
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('print-paper')
    if (mode) root.mode = mode
  }, { once: true })
  window.print()
}
