import type { StatementLine } from '../api/admin.ts'
import { csvCell } from './reportCsv.ts'

// The statement as a CSV file (step 5.133): one row per ledger line, in the order of the statement, with the balance after it.
// Times are ISO (UTC) so a spreadsheet reads them the same everywhere; amounts keep their decimal point.
export function statementCsv(lines: StatementLine[], kindLabel: (kind: StatementLine['kind']) => string): string {
  const head = ['at', 'currency', 'kind', 'amount', 'balance', 'order id', 'payment id', 'note']
  const rows = lines.map((l) => [l.at, l.currency, kindLabel(l.kind), l.amount, l.running, l.orderId, l.paymentId, l.note])
  return `﻿${[head, ...rows].map((row) => row.map((c) => csvCell(c)).join(',')).join('\n')}\n`
}
