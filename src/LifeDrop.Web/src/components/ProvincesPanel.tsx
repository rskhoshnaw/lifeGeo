import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { AddButton } from './PageHead.tsx'
import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, type Place, type Province } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from './useLoad.ts'
import { confirmAction } from './ask.tsx'

// Provinces (plan step 5.78): a province groups cities for statistics and work. It is a small list of its own, not a level of the places tree: the cities below stay as they are, and each city
// may be given one province here. The server checks places.manage on every change; a province that still has cities cannot be deleted.
export function ProvincesPanel({ admin }: { admin: AdminApi }) {
  const provinces = useLoad(useCallback(() => admin.provinces(), [admin]))
  const cities = useLoad(useCallback(() => admin.places(null), [admin]))
  const action = useAction(() => {
    provinces.reload()
    cities.reload()
  })
  const [name, setName] = useState('')
  const [form, setForm] = useState<Province | 'new' | null>(null)
  const list: Province[] = provinces.data ?? []

  const openForm = (of: Province | 'new') => {
    setName(of === 'new' ? '' : of.name)
    setForm(of)
  }

  function save(e: FormEvent) {
    e.preventDefault()
    const value = name.trim()
    if (!value || !form) return
    if (form !== 'new' && value === form.name) return setForm(null)
    void action.run(async () => {
      if (form === 'new') await admin.createProvince({ name: value, nameCkb: null, nameAr: null, nameEn: null })
      else await admin.updateProvince(form.id, { name: value, nameCkb: form.nameCkb, nameAr: form.nameAr, nameEn: form.nameEn })
      setForm(null)
    })
  }

  async function remove(p: Province) {
    if (await confirmAction({ title: t('web.provinces.deleteConfirm', { name: p.name }), confirm: t('web.provinces.delete'), danger: true })) void action.run(() => admin.deleteProvince(p.id))
  }

  // A failed load (an older server without provinces, or no right to read them) is a quiet note, not an alert on the whole Places screen; a failed change is an alert.
  const error = action.error
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-slate-600">{t('web.provinces.help')}</p>
        <AddButton label={t('web.provinces.add')} onClick={() => openForm('new')} />
      </div>
      {!form && error && <p role="alert" className="text-red-700">{error}</p>}
      {(provinces.error ?? cities.error) && <p className="text-slate-500">{t('web.provinces.unavailable')}</p>}
      {provinces.data && list.length === 0 && <p className="text-slate-600">{t('web.provinces.none')}</p>}
      <div className="grid items-start gap-6 lg:grid-cols-2">
      {list.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr>
              <th>{t('web.provinces.name')}</th>
              <th>{t('web.orders.cities')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{t('web.provinces.cities', { count: p.cityCount })}</td>
                <td className="space-x-2 text-end">
                  <button className="rounded border px-2 py-1" aria-label={`${t('web.provinces.rename')} ${p.name}`} disabled={action.busy} onClick={() => openForm(p)}>
                    {t('web.provinces.rename')}
                  </button>
                  <button className="rounded border px-2 py-1" aria-label={`${t('web.provinces.delete')} ${p.name}`} disabled={action.busy || p.cityCount > 0} title={p.cityCount > 0 ? t('web.provinces.deleteBlocked') : undefined} onClick={() => remove(p)}>
                    {t('web.provinces.delete')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {(cities.data ?? []).length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.provinces.city')}</th>
              <th>{t('web.provinces.province')}</th>
            </tr>
          </thead>
          <tbody>
            {(cities.data ?? []).map((c: Place) => (
              <tr key={c.id} className="border-b">
                <td className="py-1">{c.name}</td>
                <td>
                  <select aria-label={`${t('web.provinces.province')} ${c.name}`} className="rounded border px-2 py-1" value={c.provinceId ?? ''} disabled={action.busy}
                    onChange={(e) => void action.run(() => admin.setCityProvince(c.id, e.target.value || null))}>
                    <option value="">{t('web.provinces.noProvince')}</option>
                    {list.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      </div>
      {form && (
        <FormModal title={form === 'new' ? t('web.provinces.add') : t('web.provinces.renamePrompt', { name: form.name })} onClose={() => setForm(null)}>
          <form onSubmit={save} className="grid gap-4">
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <Field><input aria-label={t('web.provinces.name')} required maxLength={160} className="rounded border px-2 py-1" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <button type="submit" className="rounded border px-4 py-2" disabled={action.busy || !name.trim()}>
              {form === 'new' ? t('web.provinces.add') : t('web.places.save')}
            </button>
          </form>
        </FormModal>
      )}
    </div>
  )
}
