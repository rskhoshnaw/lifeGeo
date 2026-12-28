import type { TextKey } from '../i18n.ts'

// The forms of the planned features as data: which fields, in which section. When the server side of one is built, it gets a real form component and leaves this file.
export interface FieldDef { label: TextKey; kind?: 'text' | 'date' | 'money' | 'select' | 'note' }
export interface FormDef { title: TextKey; sections: { title: TextKey; fields: FieldDef[]; lines?: TextKey[]; totals?: TextKey[] }[] }

const text = (label: TextKey): FieldDef => ({ label })
const pick = (label: TextKey): FieldDef => ({ label, kind: 'select' })
const date = (label: TextKey): FieldDef => ({ label, kind: 'date' })
const money = (label: TextKey): FieldDef => ({ label, kind: 'money' })
const note: FieldDef = { label: 'web.payments.note', kind: 'note' }
const supplier = pick('web.soon.supplier')
const currency = pick('web.daily.currency')
const amount = money('web.payments.amount')
const short = (title: TextKey, fields: FieldDef[]): FormDef => ({ title, sections: [{ title, fields }] })

export const forms = {
  purchaseOrder: { title: 'web.soon.newPo', sections: [
    { title: 'web.soon.sectionOrder', fields: [supplier, pick('web.soon.destination'), date('web.soon.orderDate'), date('web.soon.expectedDate')] },
    { title: 'web.soon.sectionGoods', fields: [], lines: ['web.movements.product', 'web.orders.quantity', 'web.orders.unitPrice', 'web.orders.lineTotal'], totals: ['web.orders.total'] },
    { title: 'web.soon.sectionTerms', fields: [pick('web.soon.paymentTerms'), currency, note] },
  ] },
  supplier: short('web.soon.newSupplier', [text('web.soon.supplierName'), text('web.wholesaler.phone'), text('web.stock.city'), text('web.wholesaler.address'), text('web.soon.taxNumber'), pick('web.soon.paymentTerms'), currency, note]),
  goodsReceipt: { title: 'web.soon.newGrn', sections: [
    { title: 'web.soon.sectionReceipt', fields: [pick('web.soon.po'), pick('web.movements.warehouse'), date('web.payments.date'), text('web.soon.supplierNote')] },
    { title: 'web.soon.sectionGoods', fields: [], lines: ['web.movements.product', 'web.c360.ordered', 'web.soon.receivedQty', 'web.expiring.batch', 'web.expiring.expiry'] },
    { title: 'web.soon.sectionCheck', fields: [pick('web.soon.condition'), note] },
  ] },
  supplierBill: short('web.soon.newBill', [supplier, pick('web.soon.po'), text('web.soon.billNumber'), date('web.soon.billDate'), date('web.soon.dueDate'), currency, amount, note]),
  supplierReturn: { title: 'web.soon.newSupplierReturn', sections: [
    { title: 'web.soon.sectionReturn', fields: [supplier, pick('web.movements.warehouse'), date('web.payments.date'), pick('web.returns.reason')] },
    { title: 'web.soon.sectionGoods', fields: [], lines: ['web.movements.product', 'web.expiring.batch', 'web.orders.quantity', 'web.orders.unitPrice', 'web.orders.lineTotal'], totals: ['web.orders.total'] },
  ] },
  journal: { title: 'web.soon.newJournal', sections: [
    { title: 'web.soon.sectionVoucher', fields: [date('web.payments.date'), text('web.payments.reference'), currency, note] },
    { title: 'web.soon.sectionLines', fields: [], lines: ['web.soon.account', 'web.payments.note', 'web.soon.debit', 'web.soon.credit'], totals: ['web.soon.debitTotal', 'web.soon.creditTotal', 'web.soon.difference'] },
  ] },
  paySupplier: short('web.soon.paySupplier', [supplier, pick('web.soon.bill'), pick('web.soon.fromAccount'), pick('web.payments.method'), currency, amount, date('web.payments.date'), text('web.payments.reference')]),
  expense: short('web.soon.newExpense', [pick('web.soon.expenseKind'), pick('web.soon.fromAccount'), currency, amount, date('web.payments.date'), text('web.soon.receiptNumber'), note]),
  cheque: short('web.soon.newCheque', [pick('web.soon.chequeKind'), text('web.soon.party'), text('web.soon.bank'), text('web.soon.chequeNumber'), currency, amount, date('web.soon.dueDate'), note]),
  bankAccount: short('web.soon.newBank', [text('web.soon.accountName'), text('web.soon.bank'), text('web.soon.accountNumber'), currency, money('web.soon.openingBalance')]),
  reconcile: short('web.soon.reconcile', [pick('web.soon.account'), date('web.soon.statementDate'), money('web.soon.statementBalance'), note]),
  approvalLimits: short('web.soon.limits', [pick('web.soon.requestKind'), currency, money('web.soon.limit1'), pick('web.soon.approver1'), money('web.soon.limit2'), pick('web.soon.approver2')]),
  template: short('web.soon.editTemplate', [text('web.soon.legalName'), text('web.soon.taxNumber'), text('web.wholesaler.phone'), text('web.wholesaler.address'), { label: 'web.soon.footerText', kind: 'note' }]),
  apiKey: short('web.soon.newApiKey', [text('web.soon.integrationName'), pick('web.soon.scopes'), date('web.soon.validUntil')]),
  webhook: short('web.soon.newWebhook', [text('web.soon.integrationName'), text('web.soon.endpoint'), pick('web.soon.events')]),
} satisfies Record<string, FormDef>
