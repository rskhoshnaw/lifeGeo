import { useCallback } from 'react'
import { askSure, askValue } from './ask.tsx'
import { AddButton } from './PageHead.tsx'
import { Empty } from './States.tsx'
import { AdminApi, type Place, type Province } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from './useLoad.ts'

// Provinces (plan step 5.78): a province groups cities for statistics and work. It is a small list of its own, not a level of the places tree: the cities below stay as they are, and each city
// may be given one province here. The server checks places.manage on every change; a province that still has cities cannot be deleted.
export function ProvincesPanel({ admin, onChanged = () => {} }: { admin: AdminApi; onChanged?: () => void }) {
  const provinces = useLoad(useCallback(() => admin.provinces(), [admin]))
  const cities = useLoad(useCallback(() => admin.places(null), [admin]))
  const action = useAction(() => {
    provinces.reload()
    cities.reload()
    onChanged()
  })
  const list: Province[] = provinces.data ?? []

  async function add() {
    const name = await askValue(t('web.provinces.add'))
    if (name) void action.run(() => admin.createProvince({ name, nameCkb: null, nameAr: null, nameEn: null }))
  }

  async function rename(p: Province) {
    const value = await askValue(t('web.provinces.renamePrompt', { name: p.name }), p.name)
    if (value && value !== p.name) void action.run(() => admin.updateProvince(p.id, { name: value, nameCkb: p.nameCkb, nameAr: p.nameAr, nameEn: p.nameEn }))
  }

  async function remove(p: Province) {
    if (await askSure(t('web.provinces.deleteConfirm', { name: p.name }))) void action.run(() => admin.deleteProvince(p.id))
  }

  // A failed load (an older server without provinces, or no right to read them) is a quiet note, not an alert on the whole Places screen; a failed change is an alert.
  const error = action.error
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-slate-600">{t('web.provinces.help')}</p>
        <AddButton label={t('web.provinces.add')} onClick={() => void add()} />
      </div>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {(provinces.error ?? cities.error) && <p className="panel p-8 text-center text-slate-600">{t('web.provinces.unavailable')}</p>}
      {provinces.data && list.length === 0 && <Empty text={t('web.provinces.none')} />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
      {list.length > 0 && (
        <div className="table-scroll"><table className="w-full">
          <thead><tr><th>{t('web.provinces.province')}</th><th>{t('web.targets.modeCities')}</th><th /></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{t('web.provinces.cities', { count: p.cityCount })}</td>
                <td><div className="flex justify-end gap-2">
                  <button className="border px-2 py-1" aria-label={`${t('web.provinces.rename')} ${p.name}`} disabled={action.busy} onClick={() => void rename(p)}>{t('web.provinces.rename')}</button>
                  <button className="border px-2 py-1" aria-label={`${t('web.provinces.delete')} ${p.name}`} disabled={action.busy || p.cityCount > 0} title={p.cityCount > 0 ? t('web.provinces.deleteBlocked') : undefined} onClick={() => void remove(p)}>{t('web.provinces.delete')}</button>
                </div></td>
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
    </div>
  )
}
