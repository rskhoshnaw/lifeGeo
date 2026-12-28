import type { BalanceSheet, CashFlowStatement, ProfitLoss, ProfitTotals } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { accountName } from './ledger.ts'

/** One line of a statement on the screen, in the file and on paper: a heading, an account (with its ledger) or a total. The values have the order of the columns. */
export interface StatementLine { kind: 'head' | 'line' | 'total'; label: string; accountId?: string; values: number[] }

const head = (key: TextKey): StatementLine => ({ kind: 'head', label: t(key), values: [] })
const total = (key: TextKey, ...values: number[]): StatementLine => ({ kind: 'total', label: t(key), values })

export function profitLines(s: ProfitLoss): StatementLine[] {
  const of = (section: string): StatementLine[] => s.rows.filter((r) => r.section === section)
    .map((r) => ({ kind: 'line', label: accountName(r.name, r.systemKey), accountId: r.accountId, values: [r.amount, r.before] }))
  const sum = (key: TextKey, part: keyof ProfitTotals) => total(key, s.totals[part], s.beforeTotals[part])
  const other = of('other')
  return [
    head('web.soon.income'), ...of('income'), sum('web.soon.netSales', 'netSales'),
    head('web.soon.costOfGoods'), ...of('cost'), sum('web.soon.grossProfit', 'grossProfit'),
    head('web.soon.tabExpenses'), ...of('expense'), sum('web.stat.allExpenses', 'expenses'),
    ...other, sum('web.soon.netProfit', 'netProfit'),
  ]
}

export function balanceLines(s: BalanceSheet): StatementLine[] {
  const of = (type: string): StatementLine[] => s.rows.filter((r) => r.type === type).map((r) => ({ kind: 'line', label: accountName(r.name, r.systemKey), accountId: r.accountId, values: [r.balance] }))
  return [
    head('web.soon.assets'), ...of('asset'), total('web.soon.totalAssets', s.assets),
    head('web.gl.account.liabilities'), ...of('liability'), total('web.stat.totalDebts', s.liabilities),
    head('web.gl.account.equity'), ...of('equity'), { kind: 'line', label: t('web.stat.openProfit'), values: [s.profit] },
    total('web.soon.totalLiabilities', s.liabilities + s.equity + s.profit),
  ]
}

const parts = ['customers', 'suppliers', 'expenses', 'other', 'investing', 'financing', 'opening', 'exchange'] as const
export function cashLines(s: CashFlowStatement): StatementLine[] {
  const rows: StatementLine[] = parts.flatMap((part) => s.rows.filter((r) => r.part === part).map((r) => ({ kind: 'line' as const, label: t(`web.stat.part.${part}`), values: [r.amount, r.before] })))
  return [total('web.stat.moneyBefore', s.opening, s.beforeOpening), ...rows, total('web.stat.moneyAfter', s.closing, s.beforeClosing)]
}
