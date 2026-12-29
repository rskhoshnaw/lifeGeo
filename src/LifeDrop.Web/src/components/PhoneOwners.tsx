import { useEffect, useState } from 'react'
import type { AdminApi, PhoneOwners as Found } from '../api/admin.ts'
import { t } from '../i18n.ts'

/** Under a phone box: the customers who have the same phone already (plan step 5.172). Only a warning, two customers may share one phone. */
export function PhoneOwners({ admin, phone, except }: { admin: AdminApi; phone: string; except?: string }) {
  const [found, setFound] = useState<{ phone: string; owners: Found } | null>(null)
  const typed = phone.trim()
  useEffect(() => {
    if (typed.replace(/\D/g, '').length < 7) return
    let active = true
    const wait = setTimeout(() => admin.phoneOwners(typed, except).then((owners) => active && setFound({ phone: typed, owners }), () => undefined), 400)
    return () => { active = false; clearTimeout(wait) }
  }, [admin, typed, except])
  if (!found || found.phone !== typed || (found.owners.customers.length === 0 && found.owners.others === 0)) return null
  const names = found.owners.customers.map((c) => `${c.code} · ${c.name}`)
  return <p role="status" className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-800">{t('web.customers.phoneTaken')} {[...names, ...(found.owners.others > 0 ? [t('web.customers.phoneTakenOthers', { count: found.owners.others })] : [])].join('، ')}</p>
}
