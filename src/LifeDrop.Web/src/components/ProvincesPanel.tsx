import { Field } from './Field.tsx'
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
  const list: Province[] = provinces.data ?? []

  function add(e: FormEvent) {
    e.preventDefault()
    const value = name.trim()
    if (!value) return
    void action.run(async () => {
      await admin.createProvince({ name: value, nameCkb: null, nameAr: null, nameEn: null })
      setName('')
    })
  }

  function rename(p: Province) {
    const value = window.prompt(t('web.provinces.renamePrompt', { name: p.name }), p.name)?.trim()
    if (value && value !== p.name) void action.run(() => admin.updateProvince(p.id, { name: value, nameCkb: p.nameCkb, nameAr: p.nameAr, nameEn: p.nameEn }))
  }

  async function remove(p: Province) {
    if (await confirmAction({ title: t('web.provinces.deleteConfirm', { name: p.name }), confirm: t('web.provinces.delete'), danger: true })) void action.run(() => admin.deleteProvince(p.id))
  }

  // A failed load (an older server without provinces, or no right to read them) is a quiet note, not an alert on the whole Places screen; a failed change is an alert.
  const error = action.error
  return (
    <details open className="space-y-3 rounded border p-3">
      <summary className="cursor-pointer font-semibold">{t('web.provinces.title')}</summary>
      <p className="text-slate-600">{t('web.provinces.help')}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {(provinces.error ?? cities.error) && <p className="text-slate-500">{t('web.provinces.unavailable')}</p>}
      <form onSubmit={add} className="flex flex-wrap items-center gap-2">
        <Field><input aria-label={t('web.provinces.name')} maxLength={160} className="rounded border px-2 py-1" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <button type="submit" className="rounded border px-3 py-1" disabled={action.busy || !name.trim()}>
          {t('web.provinces.add')}
        </button>
      </form>
      {provinces.data && list.length === 0 && <p className="text-slate-600">{t('web.provinces.none')}</p>}
      {list.length > 0 && (
        <ul className="space-y-1">
          {list.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 border-b py-1">
              <span className="min-w-40 font-medium">{p.name}</span>
              <span className="text-slate-600">{t('web.provinces.cities', { count: p.cityCount })}</span>
              <button className="rounded border px-2 py-1" aria-label={`${t('web.provinces.rename')} ${p.name}`} disabled={action.busy} onClick={() => rename(p)}>
                {t('web.provinces.rename')}
              </button>
              <button className="rounded border px-2 py-1" aria-label={`${t('web.provinces.delete')} ${p.name}`} disabled={action.busy || p.cityCount > 0} title={p.cityCount > 0 ? t('web.provinces.deleteBlocked') : undefined} onClick={() => remove(p)}>
                {t('web.provinces.delete')}
              </button>
            </li>
          ))}
        </ul>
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
    </details>
  )
}
