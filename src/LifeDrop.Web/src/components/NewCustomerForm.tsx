import { useId, useState, type FormEvent } from 'react'
import { customerTypes, type AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Field } from './customerParts.tsx'
import { typeLabel } from './customerText.ts'
import { useAction } from './useLoad.ts'

// A new customer from the panel (step 5.144): only what the server needs to make one; the phone, place and position follow on the edit page that opens next.
export function NewCustomerForm({ admin, onCreated }: { admin: AdminApi; onCreated: (id: string) => void }) {
  const id = useId()
  const [form, setForm] = useState({ code: '', name: '', type: customerTypes[0] as string })
  const action = useAction()
  const ready = form.code.trim() !== '' && form.name.trim() !== ''
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!ready) return
    const created = await action.run(() => admin.createCustomer({ type: form.type, code: form.code.trim(), name: form.name.trim() }))
    if (created) onCreated(created)
  }
  return (
    <form onSubmit={(e) => void save(e)} className="space-y-4 text-sm">
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <Field id={`${id}n`} label={t('web.customers.name')}><input id={`${id}n`} required maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}c`} label={t('web.customers.code')}><input id={`${id}c`} required maxLength={50} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
        <Field id={`${id}t`} label={t('web.customers.type')}>
          <select id={`${id}t`} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{customerTypes.map((x) => <option key={x} value={x}>{typeLabel(x)}</option>)}</select>
        </Field>
      </div>
      <p className="text-slate-600">{t('web.customers.addHint')}</p>
      <div className="flex justify-end"><button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={!ready || action.busy}>{t('web.customers.addSave')}</button></div>
    </form>
  )
}
