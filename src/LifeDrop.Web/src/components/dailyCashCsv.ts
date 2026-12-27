import type { DailyCashRow } from '../api/admin.ts'
import { csvCell } from './reportCsv.ts'

// The cash and credit report as CSV (step 5.136): one row per Iraq day and currency.
export function dailyCashCsv(rows: DailyCashRow[]): string {
  const head = ['day', 'currency', 'cash sales', 'credit sales', 'received', 'paid out']
  const body = rows.map((r) => [r.day, r.currency, r.cashSales, r.creditSales, r.received, r.paidOut])
  return `\ufeff${[head, ...body].map((row) => row.map((c) => csvCell(c)).join(',')).join('\n')}\n`
}
