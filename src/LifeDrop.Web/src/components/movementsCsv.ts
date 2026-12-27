import type { StockMovementRow } from '../api/admin.ts'
import { csvCell } from './reportCsv.ts'

// The warehouse movement report as CSV (step 5.134): one row per warehouse and product; amounts keep their decimal point.
export function movementsCsv(rows: StockMovementRow[]): string {
  const head = ['warehouse code', 'warehouse', 'product code', 'product', 'unit', 'opening', 'in', 'out', 'closing']
  const body = rows.map((r) => [r.warehouseCode, r.warehouseName, r.productCode, r.productName, r.unit, r.opening, r.in, r.out, r.closing])
  return `\ufeff${[head, ...body].map((row) => row.map((c) => csvCell(c)).join(',')).join('\n')}\n`
}
