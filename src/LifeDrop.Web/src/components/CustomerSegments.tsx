import { confirmAction } from './ask.tsx'
import { useCallback, useState } from 'react'
import { AdminApi, errorMessage, type VisitPriority } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { useLoad } from './useLoad.ts'

const order = ['A', 'B', 'C', 'none'] as const

// Customers in A / B / C by how often they ordered in the last 180 days (plan step 5.91): the counts, the list on request and, for whoever may give priorities, one button that sets the
// priority that fits (A high, B and C normal, those who never order low). Nothing changes until that button is pressed. A quiet note when the list cannot be read.
export function CustomerSegments({ admin, canPrioritise }: { admin: AdminApi; canPrioritise: boolean }) {
  const list = useLoad(useCallback(() => admin.customerSegments(), [admin]))
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const items = list.data ?? []
  const count = (segment: (typeof order)[number]) => items.filter((c) => c.segment === segment).length
  const toChange = items.filter((c) => c.priority !== c.suggestedPriority)

  async function apply() {
    if (!(await confirmAction({ title: t('web.segments.title'), text: t('web.segments.confirm', { count: toChange.length }), confirm: t('web.ask.yes') }))) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      let updated = 0
      for (const priority of ['high', 'normal', 'low'] as VisitPriority[]) {
        const ids = toChange.filter((c) => c.suggestedPriority === priority).map((c) => c.id)
        for (let i = 0; i < ids.length; i += 200) updated += (await admin.setCustomerPriority({ priority, customerIds: ids.slice(i, i + 200) })).updated
      }
      setMessage(t('web.segments.applied', { count: updated }))
      list.reload()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (list.error) return <p className="text-sm text-slate-600">{t('web.segments.failed')}</p>
  if (!list.data) return null
  return (
    <section className="space-y-2 rounded border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">{t('web.segments.title')}</h3>
        <span>{order.map((s) => `${t(`web.segments.${s}` as TextKey)}: ${count(s)}`).join(' · ')}</span>
        <button className="rounded border px-2 py-1" onClick={() => setShow(!show)}>
          {t(show ? 'web.segments.hide' : 'web.segments.show')}
        </button>
        {canPrioritise && (
          <button className="rounded border px-2 py-1" disabled={busy || toChange.length === 0} onClick={() => void apply()}>
            {t('web.segments.apply', { count: toChange.length })}
          </button>
        )}
      </div>
      {message && <p role="status" className="text-green-700">{message}</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {show && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr className="border-b">
              <th className="py-1">{t('web.lapsed.customer')}</th>
              <th>{t('web.lapsed.city')}</th>
              <th>{t('web.segments.segment')}</th>
              <th>{t('web.segments.orders')}</th>
              <th>{t('web.segments.priority')}</th>
              <th>{t('web.segments.suggested')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((c) => (
              <tr key={c.id} className="border-b">
                <td className="py-1">
                  {c.code} · {c.name}
                </td>
                <td>{c.city ?? '—'}</td>
                <td>{t(`web.segments.${c.segment}` as TextKey)}</td>
                <td>{c.orders}</td>
                <td>{t(`web.priority.${c.priority}` as TextKey)}</td>
                <td>{t(`web.priority.${c.suggestedPriority}` as TextKey)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  )
}
