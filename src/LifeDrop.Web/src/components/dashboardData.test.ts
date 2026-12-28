import { periods, addDays, changePercent, niceMax, rangeOf, sumMoney, topProducts, trendOf } from './dashboardData.ts'

describe('periods of business intelligence', () => {
  it('compares the last full month with the full month before it, over the year', () => {
    expect(periods('lastMonth', '2027-01-15')).toEqual({ now: { from: '2026-12-01', to: '2026-12-31' }, before: { from: '2026-11-01', to: '2026-11-30' } })
  })
})

describe('dashboard numbers (plan step 5.144)', () => {
  it('compares a period with the days of the same length just before it', () => {
    expect(rangeOf('today', '2027-01-01')).toEqual({ now: { from: '2027-01-01', to: '2027-01-01' }, before: { from: '2026-12-31', to: '2026-12-31' } })
    expect(rangeOf('week', '2026-12-28')).toEqual({ now: { from: '2026-12-22', to: '2026-12-28' }, before: { from: '2026-12-15', to: '2026-12-21' } })
    expect(rangeOf('month', '2026-12-28')).toEqual({ now: { from: '2026-12-01', to: '2026-12-28' }, before: { from: '2026-11-03', to: '2026-11-30' } })
    expect(rangeOf('quarter', '2026-05-10').now.from).toBe('2026-04-01')
    expect(rangeOf('quarter', '2026-12-28').now.from).toBe('2026-10-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('adds money per currency only and gives no percent without a base', () => {
    expect(sumMoney([{ currency: 'USD', total: 5 }], null, [{ currency: 'IQD', total: 10 }, { currency: 'USD', total: 2 }])).toEqual([{ currency: 'IQD', total: 10 }, { currency: 'USD', total: 7 }])
    expect(changePercent(120, 100)).toBe(20)
    expect(changePercent(120, 0)).toBeNull()
  })

  it('gives every day of the chart a point, cash and credit together', () => {
    const rows = [{ day: '2026-12-27', currency: 'IQD', cashSales: 3, creditSales: 4, received: 5, paidOut: 1 }, { day: '2026-12-27', currency: 'USD', cashSales: 99, creditSales: 0, received: 0, paidOut: 0 }]
    expect(trendOf(rows, { from: '2026-12-26', to: '2026-12-27' }, 'IQD')).toEqual([{ day: '2026-12-26', sales: 0, received: 0 }, { day: '2026-12-27', sales: 7, received: 5 }])
    expect([niceMax(0), niceMax(7), niceMax(1600), niceMax(20)]).toEqual([1, 7.5, 2000, 20])
  })

  it('ranks products by money after the order discount, without cancelled orders and other currencies', () => {
    const csv = [
      'number,status,currency,discount_percent,product_code,product,unit,quantity,line_total',
      '1,delivered,IQD,50,A,"Saline, 1L",pcs,10,1000',
      '2,placed,IQD,0,B,Vitamin,box,2,700',
      '3,cancelled,IQD,0,A,"Saline, 1L",pcs,90,9000',
      '4,placed,USD,0,C,Dollar,box,1,99',
      '5,placed,IQD,0,D,Hidden price,box,3,',
    ].join('\n')
    expect(topProducts(csv, 'IQD').map((p) => [p.code, p.name, p.quantity, p.revenue, p.priced])).toEqual([['B', 'Vitamin', 2, 700, true], ['A', 'Saline, 1L', 10, 500, true], ['D', 'Hidden price', 3, 0, false]])
  })
})
