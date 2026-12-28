import { iraqTime } from '../components/when.ts'
import { LoadMore, PageHead } from '../components/PageHead.tsx'
import { LoadState } from '../components/states.tsx'
import { problemOf, type LoadProblem } from '../components/useLoad.ts'
import { Field } from '../components/Field.tsx'
import { useEffect, useState, type FormEvent } from 'react'
import { t } from '../i18n.ts'
import { auditPageSize, errorMessage, type AdminApi, type AuditEntry, type AuditFilter } from '../api/admin.ts'

// Actions written by the server today; the field also accepts any other text.
const knownActions = [
  'auth.device_rejected', 'auth.refresh_replay', 'auth.refresh_rotated', 'auth.session_issued', 'auth.session_revoked', 'auth.sessions_killed',
  'customer.approved', 'customer.created', 'customer.created_pending', 'customer.geofence_changed', 'customer.location_changed', 'customer.profile_changed', 'customer.rejected', 'customer.visit_windows_changed',
  'device.approved', 'device.blocked', 'device.registered', 'place.created', 'place.merged', 'place.updated', 'places.imported', 'region.created', 'shift.ended', 'shift.started',
  'team.created', 'team.member_assigned', 'team.member_removed', 'team.region_changed', 'user.role_assigned',
  'visit.arrived', 'visit.cancelled', 'visit.checked_in', 'visit.checked_out', 'visit.created', 'visit.created_unplanned', 'visit.en_route',
  'visit.failed', 'visit.offline_review_approved', 'visit.offline_review_rejected', 'visit.offline_review_required', 'visit.reassigned',
  'visit.postponed', 'visit.reordered', 'visit.report_saved', 'visit.status_changed',
]

const trim = (filter: AuditFilter) =>
  Object.fromEntries(Object.entries(filter).map(([k, v]) => [k, v?.trim() || undefined])) as AuditFilter

const when = iraqTime('medium')

// Audit viewer (plan step 1.20, PRD §12): search and filter only. The server limits rows to the audit.read scope
// and has no route to change or delete them, so this page offers none.
export function AuditPage({ admin }: { admin: AdminApi }) {
  const [form, setForm] = useState<AuditFilter>({})
  const [rows, setRows] = useState<AuditEntry[] | null>(null)
  const [filter, setFilter] = useState<AuditFilter>({})
  const [hasMore, setHasMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState<LoadProblem | null>(null)

  useEffect(() => {
    let active = true
    admin.auditLogs({}).then(
      (page) => active && (setRows(page), setHasMore(page.length === auditPageSize)),
      (e: unknown) => active && (setError(errorMessage(e)), setProblem(problemOf(e))),
    )
    return () => {
      active = false
    }
  }, [admin])

  async function load(next: AuditFilter, after?: AuditEntry) {
    setBusy(true)
    setError(null)
    try {
      const page = await admin.auditLogs(next, after)
      setRows(after ? [...(rows ?? []), ...page] : page)
      setFilter(next)
      setHasMore(page.length === auditPageSize)
    } catch (e) {
      setError(errorMessage(e))
      setProblem(problemOf(e))
    } finally {
      setBusy(false)
    }
  }

  function search(e?: FormEvent) {
    e?.preventDefault()
    const trimmed = trim(form)
    if (trimmed.fromDate && trimmed.toDate && trimmed.fromDate > trimmed.toDate) {
      setError(t('web.audit.dateOrder'))
      return
    }
    void load(trimmed)
  }

  function byActor(entry: AuditEntry) {
    const next = { ...form, actorId: entry.actorId }
    setForm(next)
    void load(trim(next))
  }

  const clear = () => {
    setForm({})
    void load({})
  }

  const field = (key: keyof AuditFilter) => ({ value: form[key] ?? '', onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }) })
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.audit.title')} />
      <form onSubmit={search} className="toolbar">
        <Field><input aria-label={t('web.audit.action')} list="audit-actions" className="rounded border px-2 py-1" {...field('action')} /></Field>
        <datalist id="audit-actions">
          {knownActions.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        <Field wide><input aria-label={t('web.audit.actorId')} className="w-80 rounded border px-2 py-1" {...field('actorId')} /></Field>
        <Field><input aria-label={t('web.audit.entityId')} className="rounded border px-2 py-1" {...field('entityId')} /></Field>
        <Field><input type="date" aria-label={t('web.audit.fromDate')} className="rounded border px-2 py-1" {...field('fromDate')} /></Field>
        <Field><input type="date" aria-label={t('web.audit.toDate')} className="rounded border px-2 py-1" {...field('toDate')} /></Field>
        <button type="submit" className="tool-button bg-brand-700" disabled={busy}>
          {t('web.action.search')}
        </button>
        <button type="button" className="tool-button" disabled={busy} onClick={clear}>
          {t('web.action.clear')}
        </button>
      </form>
      {error && rows && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!(error && rows) && <LoadState load={{ data: rows, error, problem, reload: () => void load(filter) }} empty={t('web.audit.none')} action={Object.values(filter).some(Boolean) ? { label: t('web.state.clearFilters'), onClick: clear } : undefined} />}
      {rows && rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.audit.time')}</th>
              <th>{t('web.audit.actor')}</th>
              <th>{t('web.audit.action')}</th>
              <th>{t('web.audit.entity')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b">
                <td className="py-2 whitespace-nowrap">{when.format(new Date(r.occurredAt))}</td>
                <td>
                  <button className="text-start font-medium text-brand-700" title={t('web.audit.onlyActor')} onClick={() => byActor(r)}>
                    {r.actorEmail ?? r.actorId}
                  </button>
                </td>
                <td>{r.action}</td>
                <td className="font-mono text-xs">{r.entityId}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {rows && hasMore && (
        <LoadMore count={rows.length} busy={busy} onClick={() => void load(filter, rows[rows.length - 1])} />
      )}
    </section>
  )
}
