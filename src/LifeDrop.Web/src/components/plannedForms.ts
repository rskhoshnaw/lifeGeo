import type { TextKey } from '../i18n.ts'

// The forms of the planned features as data: which fields, in which section. When the server side of one is built, it gets a real form component and leaves this file.
export interface FieldDef { label: TextKey; kind?: 'text' | 'date' | 'money' | 'select' | 'note' }
export interface FormDef { title: TextKey; sections: { title: TextKey; fields: FieldDef[]; lines?: TextKey[]; totals?: TextKey[] }[] }

const text = (label: TextKey): FieldDef => ({ label })
const pick = (label: TextKey): FieldDef => ({ label, kind: 'select' })
const date = (label: TextKey): FieldDef => ({ label, kind: 'date' })
const short = (title: TextKey, fields: FieldDef[]): FormDef => ({ title, sections: [{ title, fields }] })

export const forms = {
  template: short('web.soon.editTemplate', [text('web.soon.legalName'), text('web.soon.taxNumber'), text('web.wholesaler.phone'), text('web.wholesaler.address'), { label: 'web.soon.footerText', kind: 'note' }]),
  apiKey: short('web.soon.newApiKey', [text('web.soon.integrationName'), pick('web.soon.scopes'), date('web.soon.validUntil')]),
  webhook: short('web.soon.newWebhook', [text('web.soon.integrationName'), text('web.soon.endpoint'), pick('web.soon.events')]),
} satisfies Record<string, FormDef>
