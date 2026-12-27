import { describe, expect, it } from 'vitest'
import { expiringCsv } from './expiringCsv.ts'

// Plan step 5.135: the CSV has the same figures as the table, including days left (negative when expired).
describe('expiring CSV (step 5.135)', () => {
  it('writes each batch with its days left', () => {
    const csv = expiringCsv([
      { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Main', productId: 'p1', productCode: 'P', productName: 'Product, large', unit: 'box', batchNumber: 'A', expiryDate: '2027-01-26', quantity: 5, daysLeft: 30 },
      { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Main', productId: 'p1', productCode: 'P', productName: 'Product', unit: 'box', batchNumber: 'C', expiryDate: '2026-12-26', quantity: 3, daysLeft: -1 },
    ])
    expect(csv.startsWith('\ufeff')).toBe(true)
    const rows = csv.slice(1).trimEnd().split('\n')
    expect(rows[0]).toBe('warehouse code,warehouse,product code,product,unit,batch,expiry date,days left,quantity')
    expect(rows[1]).toBe('W1,Main,P,"Product, large",box,A,2027-01-26,30,5')
    expect(rows[2]).toBe('W1,Main,P,Product,box,C,2026-12-26,-1,3')
  })
})
