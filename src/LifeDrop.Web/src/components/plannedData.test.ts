import type { CustomerReturn, DailyCashRow, KpiCounts, Me, Order, Payment, SalesReport } from '../api/admin.ts'
import { lastMonths, monthlyFlow } from './accountingData.ts'
import { averageOrder, compareBars, returnRate } from './biData.ts'
import { creditSheet, deliverySheet, invoiceSheet, paymentSheet, statementSheet } from './documentData.ts'
import { fieldRoles } from './fieldRoles.ts'

const order = {
  id: 'o1', number: 'ORD-1', customerCode: 'C-1', customerName: 'Shifa', warehouseName: 'Main', total: 90, grossTotal: 100, discountPercent: 10, currency: 'IQD', status: 'delivered',
  createdAt: '2026-12-20T22:30:00Z', note: null, invoiceNumber: 7, invoiceYear: 2026, paidAmount: 40, balance: 50, driverEmail: 'driver@t1',
  items: [{ lineNo: 1, productCode: 'P-1', productName: 'Sample', unit: 'box', quantity: 10, bonus: 2, unitPrice: 10, lineTotal: 100, preparedQuantity: 10, deliveredQuantity: null }],
} as unknown as Order

describe('accounting figures', () => {
  it('lists the months over a new year, oldest first', () => {
    expect(lastMonths('2026-02-11', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })
  it('adds one currency per month and never mixes two', () => {
    const row = (day: string, currency: string, received: number, paidOut: number) => ({ day, currency, received, paidOut, cashSales: 0, creditSales: 0 }) as unknown as DailyCashRow
    expect(monthlyFlow([row('2026-11-01', 'IQD', 5, 1), row('2026-11-30', 'IQD', 7, 0), row('2026-11-30', 'USD', 900, 9)], ['2026-11', '2026-12'], 'IQD'))
      .toEqual([{ month: '2026-11', inflow: 12, outflow: 1 }, { month: '2026-12', inflow: 0, outflow: 0 }])
  })
})

describe('comparison figures', () => {
  const counts = (x: object) => ({ orders: 4, orderTotals: [{ currency: 'IQD', total: 1000 }], returnTotals: null, ...x }) as unknown as KpiCounts
  it('gives no average for orders in two currencies or without orders', () => {
    expect(averageOrder(counts({}))).toEqual({ currency: 'IQD', total: 250 })
    expect(averageOrder(counts({ orderTotals: [{ currency: 'IQD', total: 1000 }, { currency: 'USD', total: 5 }] }))).toBeNull()
    expect(averageOrder(counts({ orders: 0, orderTotals: [] }))).toBeNull()
  })
  it('counts returns against orders of the same currency only', () => {
    expect(returnRate(counts({ returnTotals: [{ currency: 'IQD', total: 25 }, { currency: 'USD', total: 900 }] }), 'IQD')).toBe(2.5)
    expect(returnRate(counts({}), 'USD')).toBeNull()
  })
  it('keeps a place that sold only in the period before', () => {
    const report = (...rows: [string, number][]) => ({ rows: rows.map(([id, total]) => ({ id, name: id, netSales: [{ currency: 'IQD', total }] })) }) as unknown as SalesReport
    expect(compareBars(report(['a', 5], ['b', 9]), report(['a', 4], ['c', 3]), 'IQD').map((b) => [b.key, b.now, b.before])).toEqual([['b', 9, 0], ['a', 5, 4], ['c', 0, 3]])
    expect(compareBars(report(['a', 5]), report(), 'USD')).toEqual([])
  })
})

describe('printed papers', () => {
  it('prints an invoice with the Iraq day, the discount and what is still owed', () => {
    const doc = invoiceSheet(order)
    expect(doc).toMatchObject({ number: '7 / 2026', date: '2026-12-21', party: 'C-1 · Shifa' })
    expect(doc.warning).toBeUndefined()
    expect(doc.totals.map(([name]) => name)).toEqual(['Subtotal', 'Discount (10%)', 'Total', 'Paid', 'Still owed'])
    expect(doc.totals[1]![1]).toMatch(/10/)
  })
  it('says on the paper that an order is a draft or cancelled', () => {
    expect(invoiceSheet({ ...order, invoiceNumber: null } as unknown as Order).warning).toMatch(/no invoice number/)
    expect(invoiceSheet({ ...order, status: 'cancelled' }).warning).toMatch(/cancelled/)
    expect(deliverySheet({ ...order, status: 'cancelled' }).warning).toMatch(/cancelled/)
  })
  it('shows no price to somebody who may not see prices', () => {
    const doc = invoiceSheet({ ...order, pricesHidden: true })
    expect(doc.rows[0]!.slice(4)).toEqual(['—', '—'])
    expect(doc.totals.every(([, value]) => value === '—')).toBe(true)
  })
  it('has no price on a delivery note and "—" for what is not delivered yet', () => {
    const doc = deliverySheet(order)
    expect(doc.columns).not.toContain('Unit price')
    expect(doc.rows[0]!.at(-1)).toBe('—')
    expect(doc.totals).toEqual([])
  })
  it('marks a payment that is not final', () => {
    const payment = { number: 'PAY-1', createdAt: '2026-12-20T08:00:00Z', customerCode: 'C-1', customerName: 'Shifa', method: 'cash', amount: 5, currency: 'IQD', direction: 'in', status: 'confirmed', note: null } as unknown as Payment
    expect(paymentSheet(payment).warning).toBeUndefined()
    expect(paymentSheet({ ...payment, status: 'collected' }).warning).toBeTruthy()
    expect(paymentSheet({ ...payment, status: 'voided' }).warning).toBeTruthy()
    expect(paymentSheet({ ...payment, direction: 'out' }).title).toBe('Refund voucher')
  })
  it('leaves refused lines out of a credit note', () => {
    const line = { lineNo: 1, productCode: 'P', productName: 'x', reason: 'damaged', quantity: 1, unit: 'box', unitPrice: 1, lineTotal: 1 }
    const doc = creditSheet({ number: 'R', createdAt: '2026-12-20T08:00:00Z', status: 'approved', customerCode: 'C', customerName: 'S', total: 1, currency: 'IQD', note: null, items: [{ ...line, decision: 'approved' }, { ...line, lineNo: 2, decision: 'rejected' }] } as unknown as CustomerReturn)
    expect(doc.rows.map((r) => r[0])).toEqual(['1'])
  })
  it('ends a statement with one balance per currency', () => {
    const line = (currency: string, running: number) => ({ at: '2026-12-20T08:00:00Z', kind: 'payment', note: null, amount: 1, currency, running })
    const doc = statementSheet({ code: 'C', name: 'S' }, { customerId: 'c', lines: [line('IQD', 5), line('USD', 2), line('IQD', 9)] } as never, '2026-12-28')
    expect(doc.totals.map(([name, value]) => [name.slice(-3), value.replace(/[^\d]/g, '')])).toEqual([['IQD', '9'], ['USD', '2']])
  })
})

describe('roles of the field desk', () => {
  const me = (...permissions: string[]) => ({ id: 'm', email: 'm', roles: [], permissions }) as Me
  it('follow the permissions that already exist', () => {
    expect(fieldRoles(me('visits.write'), ['home'])).toEqual(['seller'])
    expect(fieldRoles(me('delivery.work'), ['home'])).toEqual(['driver'])
    expect(fieldRoles(me(), ['warehouse'])).toEqual(['stock'])
    expect(fieldRoles(me('customers.approve'), ['customers'])).toEqual(['manager'])
  })
  it('are none without a permission, or when the company switched the part off', () => {
    expect(fieldRoles(me('audit.read'), ['home', 'customers', 'payments', 'returns'])).toEqual([])
    expect(fieldRoles(me('customers.approve'), ['home'])).toEqual([])
    expect(fieldRoles(null, [])).toEqual([])
  })
})
