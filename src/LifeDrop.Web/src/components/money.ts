import type { Money } from './dashboardData.ts'

export const amount = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
/** One amount, kept in one piece: without the isolate a right-to-left sentence swaps the number and its currency. */
export const money = (value: number, currency: string) => `\u2066${amount(value)} ${currency}\u2069`
export const moneyList = (list: Money[]) => (list.length === 0 ? '0' : list.map((m) => money(m.total, m.currency)).join(' · '))
