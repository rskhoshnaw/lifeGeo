import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, type FormField, type NewFormField } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
import { Loaded } from '../components/States.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'

const types: FormField['type'][] = ['text', 'number', 'choice', 'yes_no', 'date']
const appliesTo: FormField['appliesTo'][] = ['all', 'pharmacy', 'doctor', 'wholesaler', 'other']
const empty = { key: '', type: 'text' as FormField['type'], appliesTo: 'all' as FormField['appliesTo'], labelEn: '', labelCkb: '', labelAr: '', labelFa: '', options: '', isRequired: false, sortOrder: 0 }
const label = (f: FormField) => f.labelEn ?? f.labelCkb ?? f.labelAr ?? f.labelFa ?? f.key

// Extra fields of the visit report (plan step 3.2, part 2): the company manager (forms.manage) defines text, number, choice, yes/no and date fields for one
// visit type or all. A field is never deleted: it is made inactive, so the answers already given stay readable. Key, type and visit type cannot change.
export function FormsPage({ admin }: { admin: AdminApi }) {
  const [showInactive, setShowInactive] = useState(false)
  const list = useLoad(useCallback(() => admin.formFields(showInactive), [admin, showInactive]))
  const action = useAction(list.reload)
  const [form, setForm] = useState(empty)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState<string | null>(null)

  async function add(event: FormEvent) {
    event.preventDefault()
    const body: NewFormField = { ...form, key: form.key.trim(), options: form.type === 'choice' ? form.options.split(',').map((o) => o.trim()).filter(Boolean) : [] }
    const done = await action.run(async () => (await admin.createFormField(body), true))
    if (!done) return
    setAdded(body.labelEn || body.labelCkb || body.labelAr || body.labelFa || body.key)
    setForm(empty)
    setAdding(false)
  }

  const input = (key: 'labelEn' | 'labelCkb' | 'labelAr' | 'labelFa', text: TextKey) => (
    <label className="text-sm">
      {t(text)}
      <input value={form[key]} maxLength={100} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
    </label>
  )

  return (
    <section className="space-y-6 p-6 text-sm">
      <PageHead title={t('web.forms.title')}><AddButton label={t('web.forms.add')} onClick={() => (setAdded(null), setAdding(true))} /></PageHead>
      {added && <p role="status" className="tile text-green-800">{t('web.forms.added', { name: added })}</p>}
      {!adding && action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
        {t('web.forms.showInactive')}
      </label>
      {adding && <FormModal title={t('web.forms.add')} wide onClose={() => setAdding(false)}>
      <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void add(e)}>
        {action.error && <p role="alert" className="text-red-700 sm:col-span-2">{action.error}</p>}
        <label className="text-sm">
          {t('web.forms.key')}
          <input value={form.key} maxLength={40} required pattern="[a-z][a-z0-9_]{1,39}" onChange={(e) => setForm({ ...form, key: e.target.value })} />
        </label>
        <label className="text-sm">
          {t('web.forms.type')}
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as FormField['type'] })}>
            {types.map((x) => (
              <option key={x} value={x}>
                {t(`web.forms.type.${x}` as TextKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t('web.forms.appliesTo')}
          <select value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value as FormField['appliesTo'] })}>
            {appliesTo.map((x) => (
              <option key={x} value={x}>
                {t(`web.forms.applies.${x}` as TextKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t('web.forms.sort')}
          <input type="number" min={0} max={1000} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })} />
        </label>
        {input('labelEn', 'web.forms.labelEn')}
        {input('labelCkb', 'web.forms.labelCkb')}
        {input('labelAr', 'web.forms.labelAr')}
        {input('labelFa', 'web.forms.labelFa')}
        {form.type === 'choice' && (
          <label className="sm:col-span-2 text-sm">
            {t('web.forms.options')}
            <input value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} />
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.isRequired} onChange={(e) => setForm({ ...form, isRequired: e.target.checked })} />
          {t('web.forms.required')}
        </label>
        <div className="text-end">
          <button className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !(form.labelEn || form.labelCkb || form.labelAr || form.labelFa)}>
            {t('web.places.save')}
          </button>
        </div>
      </form>
      </FormModal>}
      <Loaded load={list} none={t('web.forms.none')}>{(all) => (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.forms.label')}</th>
              <th>{t('web.forms.key')}</th>
              <th>{t('web.forms.type')}</th>
              <th>{t('web.forms.appliesTo')}</th>
              <th>{t('web.forms.required')}</th>
              <th>{t('web.forms.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {all.map((f) => (
              <tr key={f.id} className="border-b align-top">
                <td className="py-2">
                  {label(f)}
                  {f.options.length > 0 && <span className="block text-xs text-slate-600">{f.options.join(' · ')}</span>}
                </td>
                <td>{f.key}</td>
                <td>{t(`web.forms.type.${f.type}` as TextKey)}</td>
                <td>{t(`web.forms.applies.${f.appliesTo}` as TextKey)}</td>
                <td>{f.isRequired ? '✓' : ''}</td>
                <td><Status value={f.isActive ? 'active' : 'inactive'}>{f.isActive ? t('web.forms.active') : t('web.forms.inactive')}</Status></td>
                <td className="whitespace-nowrap py-2 text-end [&>button]:ms-2">
                  <button className="rounded border px-2 py-1" disabled={action.busy} onClick={() => void action.run(() => admin.updateFormField(f.id, { isRequired: !f.isRequired }))}>
                    {f.isRequired ? t('web.forms.makeOptional') : t('web.forms.makeRequired')}
                  </button>
                  <button className="rounded border px-2 py-1" disabled={action.busy} onClick={() => void action.run(() => admin.updateFormField(f.id, { isActive: !f.isActive }))}>
                    {f.isActive ? t('web.forms.deactivate') : t('web.forms.activate')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}</Loaded>
    </section>
  )
}
