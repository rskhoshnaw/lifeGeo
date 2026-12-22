import type { Driver } from '../api/admin.ts'
import { driversOf } from './WarehousePage.tsx'

describe('the drivers offered for an order (step 5.102)', () => {
  const a: Driver = { id: 'a', email: 'a@t1', warehouseIds: ['w1'] }
  const b: Driver = { id: 'b', email: 'b@t1', warehouseIds: ['w2'] }
  const c: Driver = { id: 'c', email: 'c@t1', warehouseIds: [] }
  const old: Driver = { id: 'o', email: 'o@t1' }   // an older server does not say

  it('shows the drivers that work in the order\'s warehouse', () => {
    expect(driversOf([a, b, c], 'w1').map((d) => d.id)).toEqual(['a'])
    expect(driversOf([a, b, c], 'w2').map((d) => d.id)).toEqual(['b'])
  })

  it('shows every driver when none works there, so an order is never stuck', () => {
    expect(driversOf([a, b, c], 'w3').map((d) => d.id)).toEqual(['a', 'b', 'c'])
    expect(driversOf([old], 'w1').map((d) => d.id)).toEqual(['o'])
  })
})
