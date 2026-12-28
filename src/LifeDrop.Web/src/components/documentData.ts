import type { CustomerReturn, CustomerStatement, Order, Payment } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { unitLabel } from '../pages/productView.ts'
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
    title: t('web.soon.creditNote'), number: r.number, date: day(r.decidedAt ?? r.createdAt),
    ...(r.status === 'approved' ? {} : { warning: t(`web.returns.status.${r.status}` as TextKey) }),
    party: `${r.customerCode} · ${r.customerName}`,
    refs: refs([t('web.soon.orderNumber'), r.orderNumber], [t('web.orders.warehouse'), r.warehouseName], [t('web.returns.by'), r.createdByEmail]),
    columns: ['#', t('web.orders.product'), t('web.returns.reason'), t('web.orders.quantity'), t('web.orders.unitPrice'), t('web.orders.lineTotal')],
    rows: r.items.filter((l) => l.decision !== 'rejected').map((l) => [String(l.lineNo), `${l.productCode} · ${l.productName}`, t(`web.returns.reason.${l.reason}` as TextKey), `${amount(l.quantity)} ${unitLabel(l.unit)}`, value(l.unitPrice), value(l.lineTotal)]),
    totals: [[t('web.returns.total'), r.pricesHidden ? '—' : money(r.total, r.currency)]], note: r.note, signatures: both(),
  }
}

export function statementSheet(customer: { code: string; name: string }, s: CustomerStatement, today: string): DocSheet {
  const last = new Map(s.lines.map((l) => [l.currency, l.running]))
  return {
    title: t('web.statement.title'), number: customer.code, date: today, party: `${customer.code} · ${customer.name}`, refs: [],
    columns: [t('web.payments.date'), t('web.payments.note'), t('web.payments.amount'), t('web.statement.balance')],
    rows: s.lines.map((l) => [day(l.at), `${t(`web.statement.kind.${l.kind}` as TextKey)}${l.note ? ` · ${l.note}` : ''}`, money(l.amount, l.currency), money(l.running, l.currency)]),
    totals: [...last].map(([currency, running]) => [`${t('web.statement.balance')} ${currency}`, money(running, currency)]), note: null, signatures: both(),
  }
}
