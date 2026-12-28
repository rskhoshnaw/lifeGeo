import { useCallback, useState } from 'react'
import type { AdminApi, Customer } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { useLoad } from './useLoad.ts'

/** Find a customer by name, code or phone and choose one of the found (the server gives at most 100). */
export function CustomerPick({ admin, value, onChange }: { admin: AdminApi; value: string; onChange: (customer: Customer | null) => void }) {
  const [typed, setTyped] = useState('')
  const [wanted, setWanted] = useState('')
  const found = useLoad(useCallback(() => admin.customers(undefined, false, wanted), [admin, wanted]))
  const search = () => {
    if (typed.trim() === wanted) return
    onChange(null)
    setWanted(typed.trim())
  }
  return (
    <>
      <Field><input type="search" aria-label={t('web.export.customerSearch')} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={search} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search() } }} /></Field>
      <Field wide>
        <select aria-label={t('web.payments.customer')} value={value} onChange={(e) => onChange(found.data?.find((c) => c.id === e.target.value) ?? null)}>
          <option value="">{t('web.payments.chooseCustomer')}</option>
          {found.data?.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
        </select>
      </Field>
      {found.error && <p role="alert" className="text-sm text-red-700">{found.error}</p>}
    </>
  )
}
