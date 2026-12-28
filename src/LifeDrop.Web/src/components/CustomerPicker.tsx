import { useCallback, useState } from 'react'
import type { AdminApi, Customer } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { useLoad } from './useLoad.ts'

/** Search a customer and choose it. Fewer than two letters lists the newest customers, as the server searches from two letters on. */
export function CustomerPicker({ admin, value, onChange }: { admin: AdminApi; value: Customer | null; onChange: (customer: Customer | null) => void }) {
  const [text, setText] = useState('')
  const query = text.trim().length >= 2 ? text.trim() : ''
  const list = useLoad(useCallback(() => admin.customers(undefined, false, query), [admin, query]))
  const options = [...(value && !list.data?.some((c) => c.id === value.id) ? [value] : []), ...(list.data ?? [])]
  return (
    <>
      <Field><input type="search" aria-label={t('web.soon.findCustomer')} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Field><select aria-label={t('web.payments.customer')} value={value?.id ?? ''} onChange={(e) => onChange(options.find((c) => c.id === e.target.value) ?? null)}>
        <option value="">{t('web.payments.chooseCustomer')}</option>
        {options.map((c) => <option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}
      </select></Field>
      {list.error && <p role="alert" className="text-sm text-red-700">{list.error}</p>}
    </>
  )
}
