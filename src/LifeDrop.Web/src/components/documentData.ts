import type { CustomerReturn, CustomerStatement, GoodsReceipt, GoodsReceiptItem, JournalDetail, Order, PaperKind, Payment, PurchaseOrderDetail, SupplierLine, SupplierPayment, SupplierReturn, SupplierReturnItem } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { unitLabel } from '../pages/productView.ts'
import { accountLabel, entryKind } from './ledger.ts'
import { amount, money } from './money.ts'

/** Lines and numbered marks on a plain sheet; y grows downwards. */
export interface Drawing { label: string; width: number; height: number; lines: { color: string; points: [number, number][] }[]; marks: { text: string; x: number; y: number }[] }

// A printed document as plain data, made only from what the server gives (docs/PLANNED-FEATURES.md, `documents`).
export interface DocSheet {
  title: string
  number: string
  date: string
  warning?: string            // a paper that is not final says so on the paper itself
  party: string
  partyLabel?: string         // what the party is, when it is not a customer
  drawing?: Drawing
  refs: [string, string][]
  columns: string[]
  rows: string[][]
  strong?: number[]           // rows that are headings or sums
  totals: [string, string][]
  note: string | null
  signatures: string[]
  source?: { kind: PaperKind; id: string }   // the record behind it, for the QR code and for sending
  phone?: string | null                     // where to send it, when it is known
}

const day = (at: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date(at))
const refs = (...items: [string, string | null | undefined][]) => items.filter((x): x is [string, string] => !!x[1])
// The server sends the customer's own address and phone with one order.
const addressOf = (o: Order): [string, string | null | undefined][] => [[t('web.customers.address'), o.delivery?.address], [t('web.customers.phone'), o.delivery?.phone]]
const both = () => [t('web.soon.preparedBy'), t('web.soon.receivedSign')]

export function invoiceSheet(o: Order): DocSheet {
  const hidden = o.pricesHidden === true
  const price = (value: number) => (hidden ? '—' : amount(value))
  const gross = o.grossTotal ?? o.items.reduce((sum, l) => sum + l.lineTotal, 0)
  const total = (value: number) => (hidden ? '—' : money(value, o.currency))
  return {
    source: { kind: 'invoice', id: o.id }, phone: o.delivery?.phone,
    title: t('web.statement.kind.invoice'),
    number: o.invoiceNumber != null ? `${o.invoiceNumber} / ${o.invoiceYear ?? ''}` : o.number,
    date: day(o.finalizedAt ?? o.createdAt),
    ...(o.status === 'cancelled' ? { warning: t('web.soon.cancelledOrder') } : o.invoiceNumber == null ? { warning: t('web.soon.notFinal') } : {}),
    party: `${o.customerCode} · ${o.customerName}`,
    refs: refs([t('web.soon.orderNumber'), o.number], [t('web.orders.warehouse'), o.warehouseName], [t('web.soon.seller'), o.createdByEmail], ...addressOf(o)),
    columns: ['#', t('web.orders.product'), t('web.expiring.batch'), t('web.orders.quantity'), t('web.orders.unitPrice'), t('web.orders.lineTotal')],
    rows: o.items.map((l) => [String(l.lineNo), `${l.productCode} · ${l.productName}`, [l.batchNumber, l.expiryDate].filter(Boolean).join(' · ') || '—', `${amount(l.quantity)} ${unitLabel(l.unit)}${l.bonus ? ` + ${amount(l.bonus)} ${t('web.finalize.bonus')}` : ''}`, price(l.unitPrice), price(l.lineTotal)]),
    totals: [
      [t('web.soon.subtotal'), total(gross)],
      ...(o.discountPercent ? [[`${t('web.soon.discount')} (${amount(o.discountPercent)}%)`, total(o.total - gross)] as [string, string]] : []),
      [t('web.orders.total'), total(o.total)],
      ...(o.invoiceNumber != null && o.paidAmount != null && o.balance != null ? [[t('web.soon.paid'), total(o.paidAmount)], [t('web.payments.owes'), total(o.balance)]] as [string, string][] : []),
    ],
    note: o.note, signatures: both(),
  }
}

/** What went out, without prices: the driver and the customer sign it. */
export function deliverySheet(o: Order): DocSheet {
  const quantity = (value: number | null | undefined) => (value == null ? '—' : amount(value))
  return {
    source: { kind: 'delivery', id: o.id }, phone: o.delivery?.phone,
    title: t('web.soon.docDelivery'), number: o.number, date: day(o.createdAt),
    ...(o.status === 'cancelled' ? { warning: t('web.soon.cancelledOrder') } : {}),
    party: `${o.customerCode} · ${o.customerName}`,
    refs: refs([t('web.orders.warehouse'), o.warehouseName], [t('web.orders.driver'), o.driverEmail], [t('web.orders.receiver'), o.delivery?.receiverName], ...addressOf(o)),
    columns: ['#', t('web.orders.product'), t('web.expiring.batch'), t('web.c360.ordered'), t('web.orders.prepared'), t('web.orders.deliveredQuantity')],
    rows: o.items.map((l) => [String(l.lineNo), `${l.productCode} · ${l.productName}`, [l.batchNumber, l.expiryDate].filter(Boolean).join(' · ') || '—', `${amount(l.quantity)} ${unitLabel(l.unit)}`, quantity(l.preparedQuantity), quantity(l.deliveredQuantity)]),
    totals: [], note: o.delivery?.deliveryNote ?? o.note, signatures: both(),
  }
}

export function paymentSheet(p: Payment): DocSheet {
  const closed = p.status === 'voided' || p.status === 'superseded'
  return {
    source: { kind: 'payment', id: p.id },
    title: t(p.direction === 'out' ? 'web.soon.refundVoucher' : 'web.soon.receiptVoucher'), number: p.number, date: day(p.createdAt),
    ...(closed || p.status === 'collected' ? { warning: t(`web.payments.status.${p.status}` as TextKey) } : {}),
    party: `${p.customerCode} · ${p.customerName}`,
    refs: refs([t('web.payments.status'), t(`web.payments.status.${p.status}` as TextKey)], [t('web.payments.receivedBy'), p.receivedByEmail]),
    columns: [t('web.payments.method'), t('web.payments.reference'), t('web.soon.orderNumber'), t('web.payments.amount')],
    rows: [[t(`web.payments.method.${p.method}` as TextKey), p.reference ?? '—', p.orderNumber ?? '—', money(p.amount, p.currency)]],
    totals: [[t('web.orders.total'), money(p.amount, p.currency)]], note: p.note, signatures: both(),
  }
}

export function creditSheet(r: CustomerReturn): DocSheet {
  const value = (x: number) => (r.pricesHidden ? '—' : amount(x))
  return {
    source: { kind: 'credit', id: r.id },
    title: t('web.soon.creditNote'), number: r.number, date: day(r.decidedAt ?? r.createdAt),
    ...(r.status === 'approved' ? {} : { warning: t(`web.returns.status.${r.status}` as TextKey) }),
    party: `${r.customerCode} · ${r.customerName}`,
    refs: refs([t('web.soon.orderNumber'), r.orderNumber], [t('web.orders.warehouse'), r.warehouseName], [t('web.returns.by'), r.createdByEmail]),
    columns: ['#', t('web.orders.product'), t('web.returns.reason'), t('web.orders.quantity'), t('web.orders.unitPrice'), t('web.orders.lineTotal')],
    rows: r.items.filter((l) => l.decision !== 'rejected').map((l) => [String(l.lineNo), `${l.productCode} · ${l.productName}`, t(`web.returns.reason.${l.reason}` as TextKey), `${amount(l.quantity)} ${unitLabel(l.unit)}`, value(l.unitPrice), value(l.lineTotal)]),
    totals: [[t('web.returns.total'), r.pricesHidden ? '—' : money(r.total, r.currency)]], note: r.note, signatures: both(),
  }
}

export function statementSheet(customer: { id?: string; code: string; name: string; phone?: string | null }, s: CustomerStatement, today: string): DocSheet {
  const last = new Map(s.lines.map((l) => [l.currency, l.running]))
  return {
    ...(customer.id ? { source: { kind: 'statement' as const, id: customer.id } } : {}), phone: customer.phone,
    title: t('web.statement.title'), number: customer.code, date: today, party: `${customer.code} · ${customer.name}`, refs: [],
    columns: [t('web.payments.date'), t('web.payments.note'), t('web.payments.amount'), t('web.statement.balance')],
    rows: s.lines.map((l) => [day(l.at), `${t(`web.statement.kind.${l.kind}` as TextKey)}${l.note ? ` · ${l.note}` : ''}`, money(l.amount, l.currency), money(l.running, l.currency)]),
    totals: [...last].map(([currency, running]) => [`${t('web.statement.balance')} ${currency}`, money(running, currency)]), note: null, signatures: both(),
  }
}

// Papers of purchasing and accounting (step 5.167). A document that was taken back says so on the paper.
const taken = (d: { reversesId: string | null; reversedById: string | null }) => (d.reversedById ? { warning: t('web.buy.takenBack') } : d.reversesId ? { warning: t('web.buy.isBack') } : {})
const goods = (i: { productCode: string; productName: string }) => `${i.productCode} · ${i.productName}`
const batchOf = (i: { batch: string | null; expiry: string | null }) => [i.batch, i.expiry].filter(Boolean).join(' · ') || '—'
const inOut = () => [t('web.soon.preparedBy'), t('web.doc.approvedSign')]

export function purchaseOrderSheet({ order: o, items }: PurchaseOrderDetail): DocSheet {
  const price = (value: number | null) => (value === null ? '—' : amount(value))
  return {
    source: { kind: 'order', id: o.id },
    title: t('web.soon.po'), number: o.number, date: o.date, ...(o.status === 'approved' || o.status === 'closed' ? {} : { warning: t(`web.buy.status.${o.status}`) }),
    party: o.supplierName, partyLabel: t('web.soon.supplier'),
    refs: refs([t('web.movements.warehouse'), o.warehouseName], [t('web.soon.expectedDate'), o.expectedDate], [t('web.acc.by'), o.createdBy], [t('web.doc.approvedBy'), o.approvedBy]),
    columns: ['#', t('web.orders.product'), t('web.orders.quantity'), t('web.orders.unitPrice'), t('web.orders.lineTotal')],
    rows: items.map((i, n) => [String(n + 1), goods(i), `${amount(i.quantity)} ${unitLabel(i.unit)}`, price(i.unitPrice), i.unitPrice === null ? '—' : amount(Math.round(i.quantity * i.unitPrice * 1000) / 1000)]),
    totals: o.total === null ? [] : [[t('web.orders.total'), money(o.total, o.currency)]], note: o.note, signatures: inOut(),
  }
}

/** What came in, without prices: the store keeper and the one who brought it sign. */
export function receiptSheet({ receipt: r, items }: { receipt: GoodsReceipt; items: GoodsReceiptItem[] }): DocSheet {
  return {
    source: { kind: 'receipt', id: r.id },
    title: t('web.buy.returnFrom'), number: r.number, date: r.date, ...taken(r), party: r.supplierName, partyLabel: t('web.soon.supplier'),
    refs: refs([t('web.soon.po'), r.orderNumber], [t('web.movements.warehouse'), r.warehouseName], [t('web.soon.supplierNote'), r.deliveryNote], [t('web.acc.by'), r.createdBy]),
    columns: ['#', t('web.orders.product'), t('web.expiring.batch'), t('web.buy.good'), t('web.buy.damaged')],
    rows: items.map((i, n) => [String(n + 1), goods(i), batchOf(i), `${amount(i.quantity)} ${unitLabel(i.unit)}`, amount(i.damaged)]),
    totals: [], note: r.note, signatures: [t('web.doc.receivedBy'), t('web.doc.deliveredBy')],
  }
}

/** The debit note: goods that go back to the supplier, and what he owes us for them. */
export function debitSheet({ return: r, items }: { return: SupplierReturn; items: SupplierReturnItem[] }): DocSheet {
  return {
    source: { kind: 'debit', id: r.id },
    title: t('web.doc.debitNote'), number: r.number, date: r.date, ...taken(r), party: r.supplierName, partyLabel: t('web.soon.supplier'),
    refs: refs([t('web.buy.returnFrom'), r.receiptNumber], [t('web.movements.warehouse'), r.warehouseName], [t('web.returns.reason'), t(`web.buy.reason.${r.reason}`)], [t('web.acc.by'), r.createdBy]),
    columns: ['#', t('web.orders.product'), t('web.expiring.batch'), t('web.buy.good'), t('web.buy.damaged'), t('web.orders.unitPrice'), t('web.orders.lineTotal')],
    rows: items.map((i, n) => [String(n + 1), goods(i), batchOf(i), amount(i.quantity), amount(i.damaged), amount(i.unitPrice), amount(i.amount)]),
    totals: [[t('web.orders.total'), money(r.total, r.currency)]], note: r.note, signatures: both(),
  }
}

export function supplierPaymentSheet(p: SupplierPayment): DocSheet {
  return {
    source: { kind: 'supplierPayment', id: p.id },
    title: t('web.doc.supplierPayment'), number: p.number, date: p.date, ...(p.status === 'approved' ? taken(p) : { warning: t(`web.buy.status.${p.status}`) }), party: p.supplierName, partyLabel: t('web.soon.supplier'),
    refs: refs([t('web.acc.by'), p.createdBy], [t('web.doc.approvedBy'), p.status === 'approved' ? p.decidedBy : null]),
    columns: [t('web.soon.fromAccount'), t('web.payments.reference'), t('web.soon.bill'), t('web.payments.amount')],
    rows: [[p.accountName, p.reference ?? '—', p.billNumber ?? '—', money(p.amount, p.currency)]],
    totals: [[t('web.orders.total'), money(p.amount, p.currency)], ...(p.currency !== p.settledCurrency ? [[t('web.doc.settled'), money(p.settledAmount, p.settledCurrency)] as [string, string]] : [])],
    note: p.note, signatures: [t('web.doc.approvedSign'), t('web.soon.receivedSign')],
  }
}

export function supplierStatementSheet(name: string, lines: SupplierLine[], today: string, supplierId?: string): DocSheet {
  const last = new Map(lines.map((l) => [l.currency, l.running]))
  return {
    ...(supplierId ? { source: { kind: 'supplierStatement' as const, id: supplierId } } : {}),
    title: t('web.doc.supplierStatement'), number: '', date: today, party: name, partyLabel: t('web.soon.supplier'), refs: [],
    columns: [t('web.payments.date'), t('web.payments.note'), t('web.payments.amount'), t('web.statement.balance')],
    rows: lines.map((l) => [l.date, `${t(`web.buy.ledger.${l.kind}`)}${l.note ? ` · ${l.note}` : ''}`, money(l.amount, l.currency), money(l.running, l.currency)]),
    totals: [...last].map(([currency, running]) => [`${t('web.statement.balance')} ${currency}`, money(running, currency)]), note: null, signatures: both(),
  }
}

export function journalSheet({ entry: e, lines }: JournalDetail): DocSheet {
  return {
    source: { kind: 'journal', id: e.id },
    title: t('web.doc.journal'), number: e.number, date: e.date, ...taken(e), party: e.description ?? entryKind(e), partyLabel: t('web.gl.description'),
    refs: refs([t('web.gl.kind'), entryKind(e)], [t('web.gl.reference'), e.reference], [t('web.acc.by'), e.createdBy], [t('web.doc.reverses'), e.reversesNumber]),
    columns: [t('web.soon.account'), t('web.soon.debit'), t('web.soon.credit'), t('web.gl.original'), t('web.payments.note')],
    rows: [...lines.map((l) => [accountLabel({ code: l.accountCode, name: l.accountName, systemKey: l.accountSystemKey }), l.debit > 0 ? amount(l.debit) : '', l.credit > 0 ? amount(l.credit) : '', l.currency === 'IQD' ? '' : `${money(l.amount, l.currency)} × ${amount(l.rate)}`, l.note ?? '']),
      [t('web.orders.total'), amount(e.total), amount(e.total), '', '']],
    strong: [lines.length], totals: [], note: null, signatures: inOut(),
  }
}
