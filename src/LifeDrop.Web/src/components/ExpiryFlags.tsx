import { useEffect, useState } from 'react'
import type { AdminApi, ExpiryFlag } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { Skeleton } from './States.tsx'

// Plan step 5.140c: the products that track expiry; a warehouse with the batch-required rule takes them in only with batch and expiry day.
export function ExpiryFlags({ admin }: { admin: AdminApi }) {
  const [items, setItems] = useState<ExpiryFlag[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [find, setFind] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    admin.expiryFlags().then((rows) => alive && setItems(rows)).catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      alive = false
    }
  }, [admin])

  const toggle = async (row: ExpiryFlag) => {
    setBusy(true)
    setError(null)
    try {
      await admin.setTracksExpiry(row.id, !row.tracksExpiry)
      setItems((current) => current?.map((x) => (x.id === row.id ? { ...x, tracksExpiry: !x.tracksExpiry } : x)) ?? null)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-4 text-sm">
      <h3 className="text-lg font-semibold">{t('web.expiryFlags.title')}</h3>
      <p className="text-slate-600">{t('web.expiryFlags.help')}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!items && !error && <Skeleton />}
      {items && <Field><input type="search" aria-label={t('web.catalog.search')} value={find} onChange={(e) => setFind(e.target.value)} /></Field>}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {items?.filter((row) => `${row.code} ${row.name}`.toLowerCase().includes(find.trim().toLowerCase())).map((row) => (
        <label key={row.id} className="tile flex items-center gap-2">
          <input type="checkbox" aria-label={t('web.expiryFlags.tracks', { name: row.name })} checked={row.tracksExpiry} disabled={busy} onChange={() => void toggle(row)} />
          <span>{row.code} · {row.name}</span>
        </label>
      ))}
      </div>
    </section>
  )
}
