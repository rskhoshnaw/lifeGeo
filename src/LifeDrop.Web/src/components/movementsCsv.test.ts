import { describe, expect, it } from 'vitest'
import { movementsCsv } from './movementsCsv.ts'

// Plan step 5.134: the CSV has the same figures as the table, one row per warehouse and product.
describe('movements CSV (step 5.134)', () => {
  it('writes the figures of each row', () => {
    const csv = movementsCsv([
      { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Main, first', productId: 'p1', productCode: 'P', productName: 'Product', unit: 'box', opening: 0, in: 9, out: -3, closing: 6 },
    ])
    expect(csv.startsWith('\ufeff')).toBe(true)
    const rows = csv.slice(1).trimEnd().split('\n')
    expect(rows[0]).toBe('warehouse code,warehouse,product code,product,unit,opening,in,out,closing')
    expect(rows[1]).toBe('W1,"Main, first",P,Product,box,0,9,-3,6')
  })
})
