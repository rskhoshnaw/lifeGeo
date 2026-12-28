import { describe, expect, it } from 'vitest'
import type { JournalDetail, PurchaseOrderDetail, SupplierPayment, SupplierReturn } from '../api/admin.ts'
import { debitSheet, journalSheet, purchaseOrderSheet, receiptSheet, supplierPaymentSheet, supplierStatementSheet } from './documentData.ts'

// Step 5.167: the papers of purchasing and accounting are made only from the record, and one that is not final says so.
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(/[\u2066-\u2069]/g, ''))
const back = { reversesId: null, reversedById: null }

describe('papers of purchasing and accounting', () => {
  const order = { order: { number: 'PO-2026-00001', supplierName: 'Medica', warehouseName: 'Main', currency: 'USD', date: '2026-12-20', expectedDate: null, status: 'approved', total: 31.5, note: 'Soon', createdBy: 'w@t1', approvedBy: 'f@t1' },
    items: [{ productCode: 'P', productName: 'Sample', unit: 'box', quantity: 3, unitPrice: 10.5 }] } as unknown as PurchaseOrderDetail

  it('prints an order with its sums, warns while it is not approved, and hides prices that the server hid', () => {
    const sheet = purchaseOrderSheet(order)
    expect(plain([sheet.partyLabel, sheet.party, sheet.rows, sheet.totals, sheet.warning])).toEqual(['Supplier', 'Medica', [['1', 'P · Sample', '3 Box', '10.5', '31.5']], [['Total', '31.5 USD']], null])
    expect(purchaseOrderSheet({ ...order, order: { ...order.order, status: 'submitted' } }).warning).toBeTruthy()
    const hidden = purchaseOrderSheet({ ...order, order: { ...order.order, total: null }, items: [{ ...order.items[0]!, unitPrice: null }] })
    expect([hidden.rows[0]!.slice(3), hidden.totals]).toEqual([['—', '—'], []])
  })

  it('prints a goods receipt without any price, and says that it was taken back', () => {
    const receipt = { receipt: { ...back, number: 'GR-1', orderNumber: 'PO-1', supplierName: 'Medica', warehouseName: 'Main', date: '2026-12-21', deliveryNote: 'D-7', reversedById: 'x' }, items: [{ productCode: 'P', productName: 'Sample', unit: 'box', batch: 'B1', expiry: '2028-01-01', quantity: 3, damaged: 1 }] } as never
    const sheet = receiptSheet(receipt)
    expect(sheet.rows).toEqual([['1', 'P · Sample', 'B1 · 2028-01-01', '3 Box', '1']])
    expect(sheet.totals).toEqual([])
    expect(sheet.warning).toBe('Taken back')
  })

  it('prints a debit note, a payment in another currency and a statement', () => {
    const debit = debitSheet({ return: { ...back, number: 'PR-1', supplierName: 'Medica', receiptNumber: 'GR-1', warehouseName: 'Main', date: '2026-12-22', reason: 'expired', currency: 'IQD', total: 2000 } as SupplierReturn, items: [{ productCode: 'P', productName: 'Sample', unit: 'box', batch: null, expiry: null, quantity: 2, damaged: 0, billed: 2, unitPrice: 1000, amount: 2000 }] })
    expect(plain([debit.title, debit.rows[0], debit.totals])).toEqual(['Debit note', ['1', 'P · Sample', '—', '2', '0', '1,000', '2,000'], [['Total', '2,000 IQD']]])
    const payment = { ...back, number: 'SP-1', supplierName: 'Medica', billNumber: 'SB-1', accountName: 'Till', currency: 'IQD', amount: 15000, settledCurrency: 'USD', settledAmount: 10, date: '2026-12-22', reference: null, note: null, status: 'approved', decidedBy: 'f@t1', createdBy: 'f@t1' } as SupplierPayment
    expect(plain(supplierPaymentSheet(payment).totals)).toEqual([['Total', '15,000 IQD'], ['Taken off the debt', '10 USD']])
    expect(supplierPaymentSheet(payment).warning).toBeUndefined()
    expect(supplierPaymentSheet({ ...payment, status: 'submitted' }).warning).toBeTruthy()
    const line = (kind: 'bill' | 'payment', currency: string, amount: number, running: number) => ({ seq: 1, date: '2026-12-22', kind, currency, amount, running, note: null, refId: 'x' })
    expect(plain(supplierStatementSheet('Medica', [line('bill', 'IQD', 500, 500), line('bill', 'USD', 9, 9), line('payment', 'IQD', -200, 300)], '2026-12-28').totals)).toEqual([['Balance IQD', '300 IQD'], ['Balance USD', '9 USD']])
  })

  it('prints a voucher whose two sides stand under each other', () => {
    const line = (code: string, debit: number, credit: number, more = {}) => ({ lineNo: 1, accountId: code, accountCode: code, accountName: 'Name', accountSystemKey: null, debit, credit, currency: 'IQD', amount: debit - credit, rate: 1, note: null, ...more })
    const sheet = journalSheet({ entry: { ...back, id: 'e', seq: 1, number: 'JV-1', kind: 'manual', date: '2026-12-22', description: 'Rent', reference: null, total: 15000, createdBy: 'f@t1', createdAt: '', reversesNumber: null, reversedByNumber: null } as JournalDetail['entry'], lines: [line('6200', 15000, 0, { currency: 'USD', amount: 10, rate: 1500 }), line('1101', 0, 15000)] })
    expect(plain(sheet.rows)).toEqual([['6200 · Name', '15,000', '', '10 USD × 1,500', ''], ['1101 · Name', '', '15,000', '', ''], ['Total', '15,000', '15,000', '', '']])
    expect(sheet.strong).toEqual([2])
  })
})
