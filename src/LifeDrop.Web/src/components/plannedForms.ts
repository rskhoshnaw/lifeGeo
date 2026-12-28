import type { TextKey } from '../i18n.ts'

// The forms of the planned features as data: which fields, in which section. When the server side of one is built, it gets a real form component and leaves this file.
export interface FieldDef { label: TextKey; kind?: 'text' | 'date' | 'money' | 'select' | 'note' }
export interface FormDef { title: TextKey; sections: { title: TextKey; fields: FieldDef[]; lines?: TextKey[]; totals?: TextKey[] }[] }

const text = (label: TextKey): FieldDef => ({ label })
const pick = (label: TextKey): FieldDef => ({ label, kind: 'select' })
const date = (label: TextKey): FieldDef => ({ label, kind: 'date' })
const money = (label: TextKey): FieldDef => ({ label, kind: 'money' })
const note: FieldDef = { label: 'web.payments.note', kind: 'note' }
const currency = pick('web.daily.currency')
const amount = money('web.payments.amount')
const short = (title: TextKey, fields: FieldDef[]): FormDef => ({ title, sections: [{ title, fields }] })

export const forms = {
  expense: short('web.soon.newExpense', [pick('web.soon.expenseKind'), pick('web.soon.fromAccount'), currency, amount, date('web.payments.date'), text('web.soon.receiptNumber'), note]),
  cheque: short('web.soon.newCheque', [pick('web.soon.chequeKind'), text('web.soon.party'), text('web.soon.bank'), text('web.soon.chequeNumber'), currency, amount, date('web.soon.dueDate'), note]),
  reconcile: short('web.soon.reconcile', [pick('web.soon.account'), date('web.soon.statementDate'), money('web.soon.statementBalance'), note]),
  approvalLimits: short('web.soon.limits', [pick('web.soon.requestKind'), currency, money('web.soon.limit1'), pick('web.soon.approver1'), money('web.soon.limit2'), pick('web.soon.approver2')]),
  template: short('web.soon.editTemplate', [text('web.soon.legalName'), text('web.soon.taxNumber'), text('web.wholesaler.phone'), text('web.wholesaler.address'), { label: 'web.soon.footerText', kind: 'note' }]),
  apiKey: short('web.soon.newApiKey', [text('web.soon.integrationName'), pick('web.soon.scopes'), date('web.soon.validUntil')]),
  webhook: short('web.soon.newWebhook', [text('web.soon.integrationName'), text('web.soon.endpoint'), pick('web.soon.events')]),
} satisfies Record<string, FormDef>
