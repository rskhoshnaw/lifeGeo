import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, type FormField, type NewFormField } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { Badge } from '../components/Badge.tsx'
import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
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
  const adding = useAction(list.reload)
  const [form, setForm] = useState(empty)
  const [creating, setCreating] = useState(false)

  async function add(event: FormEvent) {
    event.preventDefault()
    const body: NewFormField = { ...form, key: form.key.trim(), options: form.type === 'choice' ? form.options.split(',').map((o) => o.trim()).filter(Boolean) : [] }
    const done = await adding.run(async () => (await admin.createFormField(body), true))
    if (!done) return
    setForm(empty)
    setCreating(false)
  }

  const input = (key: 'labelEn' | 'labelCkb' | 'labelAr' | 'labelFa', text: TextKey) => (
    <Field><input aria-label={t(text)} dir={key === 'labelEn' ? 'ltr' : 'rtl'} value={form[key]} maxLength={100} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></Field>
  )

  return (
    <section className="space-y-5 p-4 lg:p-6">
      <PageHead title={t('web.forms.title')}>
        <label className="flex items-center gap-2 px-2">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          {t('web.forms.showInactive')}
        </label>
        <AddButton label={t('web.forms.add')} onClick={() => setCreating(true)} />
      </PageHead>
      {(list.error || action.error) && <p role="alert" className="text-sm text-red-700">{list.error ?? action.error}</p>}
      {list.data?.length === 0 && <p className="panel p-6 text-slate-600">{t('web.forms.none')}</p>}
      {list.data && list.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr>
              <th>{t('web.forms.label')}</th>
              <th>{t('web.forms.type')}</th>
              <th>{t('web.forms.appliesTo')}</th>
              <th>{t('web.forms.required')}</th>
              <th>{t('web.forms.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data.map((f) => (
              <tr key={f.id}>
                <td>
                  {label(f)}
                  <bdi dir="ltr" className="block w-fit text-xs font-normal text-slate-500">{f.key}</bdi>
                </td>
                <td>
                  {t(`web.forms.type.${f.type}` as TextKey)}
                  {f.options.length > 0 && <span className="block text-xs text-slate-600">{f.options.join(' · ')}</span>}
                </td>
                <td>{t(`web.forms.applies.${f.appliesTo}` as TextKey)}</td>
                <td>{f.isRequired ? <Badge tone="info">{t('web.forms.required')}</Badge> : '—'}</td>
                <td><Status value={f.isActive ? 'active' : 'inactive'}>{f.isActive ? t('web.forms.active') : t('web.forms.inactive')}</Status></td>
                <td>
                  <div className="flex justify-end gap-2 whitespace-nowrap">
                    <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => void action.run(() => admin.updateFormField(f.id, { isRequired: !f.isRequired }))}>
                      {f.isRequired ? t('web.forms.makeOptional') : t('web.forms.makeRequired')}
                    </button>
                    <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => void action.run(() => admin.updateFormField(f.id, { isActive: !f.isActive }))}>
                      {f.isActive ? t('web.forms.deactivate') : t('web.forms.activate')}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {creating && (
        <FormModal title={t('web.forms.add')} wide onClose={() => setCreating(false)}>
          <form className="space-y-4 text-sm" onSubmit={(e) => void add(e)}>
            {adding.error && <p role="alert" className="text-red-700">{adding.error}</p>}
            <div className="grid gap-4 sm:grid-cols-2">
              {input('labelEn', 'web.forms.labelEn')}
              {input('labelCkb', 'web.forms.labelCkb')}
              {input('labelAr', 'web.forms.labelAr')}
              {input('labelFa', 'web.forms.labelFa')}
              <Field><input aria-label={t('web.forms.key')} dir="ltr" value={form.key} maxLength={40} required pattern="[a-z][a-z0-9_]{1,39}" onChange={(e) => setForm({ ...form, key: e.target.value })} /></Field>
              <Field><input type="number" aria-label={t('web.forms.sort')} min={0} max={1000} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })} /></Field>
              <Field><select aria-label={t('web.forms.type')} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as FormField['type'] })}>
                {types.map((x) => <option key={x} value={x}>{t(`web.forms.type.${x}` as TextKey)}</option>)}
              </select></Field>
              <Field><select aria-label={t('web.forms.appliesTo')} value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value as FormField['appliesTo'] })}>
                {appliesTo.map((x) => <option key={x} value={x}>{t(`web.forms.applies.${x}` as TextKey)}</option>)}
              </select></Field>
              {form.type === 'choice' && (
                <div className="grid sm:col-span-2"><Field><input aria-label={t('web.forms.options')} value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} /></Field></div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={form.isRequired} onChange={(e) => setForm({ ...form, isRequired: e.target.checked })} />
                {t('web.forms.required')}
              </label>
              <button className="bg-brand-700 px-4 py-2 text-white" disabled={adding.busy || !(form.labelEn || form.labelCkb || form.labelAr || form.labelFa)}>{t('web.forms.add')}</button>
            </div>
          </form>
        </FormModal>
      )}
    </section>
  )
}
