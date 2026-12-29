import { Field } from './Field.tsx'
import { useCallback, useState } from 'react'
import { AdminApi, customerTypes, doctorClasses, doctorSpecialties, type CustomerFilters, type UserSummary } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { PlaceCascade } from './PlaceCascade.tsx'
import { useLoad } from './useLoad.ts'

const typeKey = (type: string) => (type === 'MedicalAssistant' ? 'medical_assistant' : type.toLowerCase())

// The filters of the customer list (plan step 5.28): type, place, owner, who added it, the days it was added, specialty, class, position, dealer and cooperates.
// Every change is sent up at once, so the list follows the filters; `users` may be empty (a caller who cannot list users has no owner filters).
export function CustomerFilterBar({ admin, users, filters, onChange, money = false }: { admin: AdminApi; users: UserSummary[]; filters: CustomerFilters; onChange: (filters: CustomerFilters) => void; money?: boolean }) {
  const [path, setPath] = useState<string[]>([])
  const provinces = useLoad(useCallback(() => admin.provinces().catch(() => []), [admin])).data ?? []   // a caller who cannot read them simply has no province filter
  const set = (patch: Partial<CustomerFilters>) => onChange({ ...filters, ...patch })
  const yesNo = (name: 'hasLocation' | 'dealer' | 'cooperates' | 'owes', any: TextKey) => (
    <Field><select aria-label={t(any)} className="rounded border px-2 py-1" value={filters[name] ?? ''} onChange={(e) => set({ [name]: e.target.value as 'yes' | 'no' | '' })}>
      <option value="">{t(any)}</option>
      <option value="yes">{t('web.customers.yes')}</option>
      <option value="no">{t('web.customers.no')}</option>
    </select></Field>
  )
  const userSelect = (name: 'ownerId' | 'createdBy', any: TextKey) => (
    <Field><select aria-label={t(any)} className="rounded border px-2 py-1" value={filters[name] ?? ''} onChange={(e) => set({ [name]: e.target.value })}>
      <option value="">{t(any)}</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>{u.email ?? u.id}</option>
      ))}
    </select></Field>
  )

  return (
    <div className="space-y-2 border-t pt-3 text-sm">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{t('web.customers.filtersTitle')}</h3>
        <button
          className="rounded border px-2 py-1"
          onClick={() => {
            setPath([])
            onChange({})
          }}
        >
          {t('web.customers.clearFilters')}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.customers.allTypes')} className="rounded border px-2 py-1" value={filters.type ?? ''} onChange={(e) => set({ type: e.target.value })}>
          <option value="">{t('web.customers.allTypes')}</option>
          {customerTypes.map((x) => (
            <option key={x} value={x}>{t(`app.type.${typeKey(x)}` as TextKey)}</option>
          ))}
        </select></Field>
        {provinces.length > 0 && (
          <Field><select aria-label={t('web.customers.allProvinces')} className="rounded border px-2 py-1" value={filters.provinceId ?? ''} onChange={(e) => set({ provinceId: e.target.value })}>
            <option value="">{t('web.customers.allProvinces')}</option>
            {provinces.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select></Field>
        )}
        {users.length > 0 && userSelect('ownerId', 'web.customers.allOwners')}
        {users.length > 0 && userSelect('createdBy', 'web.customers.allCreators')}
        <label className="flex items-center gap-1">
          {t('web.customers.addedFrom')}
          <input type="date" className="rounded border px-2 py-1" value={filters.createdFrom ?? ''} onChange={(e) => set({ createdFrom: e.target.value })} />
        </label>
        <label className="flex items-center gap-1">
          {t('web.customers.addedTo')}
          <input type="date" className="rounded border px-2 py-1" value={filters.createdTo ?? ''} onChange={(e) => set({ createdTo: e.target.value })} />
        </label>
        <Field><select aria-label={t('web.customers.allSpecialties')} className="rounded border px-2 py-1" value={filters.specialty ?? ''} onChange={(e) => set({ specialty: e.target.value })}>
          <option value="">{t('web.customers.allSpecialties')}</option>
          {doctorSpecialties.map((x) => (
            <option key={x} value={x}>{t(`specialty.${x}` as TextKey)}</option>
          ))}
        </select></Field>
        <Field><select aria-label={t('web.customers.allClasses')} className="rounded border px-2 py-1" value={filters.customerClass ?? ''} onChange={(e) => set({ customerClass: e.target.value })}>
          <option value="">{t('web.customers.allClasses')}</option>
          {doctorClasses.map((x) => (
            <option key={x} value={x}>{x}</option>
          ))}
        </select></Field>
        {yesNo('hasLocation', 'web.customers.locationAny')}
        {yesNo('dealer', 'web.customers.dealerAny')}
        {yesNo('cooperates', 'web.customers.cooperatesAny')}
        {money && yesNo('owes', 'web.customers.owesAny')}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <PlaceCascade
          admin={admin}
          path={path}
          labelPrefix={`${t('web.customers.filtersTitle')}: `}
          onChange={(next) => {
            setPath(next)
            set({ placeId: next[next.length - 1] ?? '' })
          }}
        />
      </div>
    </div>
  )
}
