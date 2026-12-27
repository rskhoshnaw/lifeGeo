import type { ExpiringBatchRow } from '../api/admin.ts'
import { csvCell } from './reportCsv.ts'

// The expiring-stock report as CSV (step 5.135): one row per batch, soonest first; negative days left means already expired.
export function expiringCsv(rows: ExpiringBatchRow[]): string {
  const head = ['warehouse code', 'warehouse', 'product code', 'product', 'unit', 'batch', 'expiry date', 'days left', 'quantity']
  const body = rows.map((r) => [r.warehouseCode, r.warehouseName, r.productCode, r.productName, r.unit, r.batchNumber, r.expiryDate, r.daysLeft, r.quantity])
  return `\ufeff${[head, ...body].map((row) => row.map((c) => csvCell(c)).join(',')).join('\n')}\n`
}
