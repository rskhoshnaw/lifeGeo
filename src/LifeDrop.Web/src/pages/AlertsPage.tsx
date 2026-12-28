import { askReason } from '../components/ask.tsx'
import { useCallback, useState } from 'react'
import { RefreshCw, ShieldAlert, SlidersHorizontal, TriangleAlert } from 'lucide-react'
import { AdminApi, can, Permissions, reviewedAlertKinds, type Alert, type Me, type ShiftAlertSettings } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { Badge, type Tone } from '../components/Badge.tsx'
import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { PageHead } from '../components/PageHead.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'

const time = iraqTime()
const statuses = ['', 'new', 'seen', 'handled']
const statusTone: Record<Alert['status'], Tone> = { new: 'warn', seen: 'info', handled: 'good' }
const outcomeTone: Record<string, Tone> = { valid: 'good', suspicious: 'warn', fraud: 'bad' }
const severityTone: Record<Alert['severity'], Tone> = { info: 'neutral', warning: 'warn', critical: 'bad' }
// The colour of the edge and of the icon; the severity is also written as a word.
const looks: Record<Alert['severity'], { edge: string; well: string }> = {
  info: { edge: 'border-s-slate-300', well: 'bg-slate-100 text-slate-700' },
  warning: { edge: 'border-s-amber-800', well: 'bg-amber-100 text-amber-800' },
  critical: { edge: 'border-s-red-700', well: 'bg-red-100 text-red-700' },
}

// The evidence the scan kept, as short "name: value" pairs (numbers and times that were computed); a time is shown in Iraq time.
const shown = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(value) && !Number.isNaN(Date.parse(value)) ? time.format(new Date(value)) : String(value))
function evidence(a: Alert): string[] {
  if (!a.evidence) return []
  try {
    return Object.entries(JSON.parse(a.evidence) as Record<string, unknown>).map(([k, v]) => `${k}: ${shown(v)}`)
  } catch {
    return []
  }
}
const detail = (a: Alert) => (a.detail && a.kind === 'visit_long_stay' ? ` (${t(`web.alerts.detail.${a.detail}` as TextKey)})` : a.detail ? ` (\u2066${a.detail}\u2069)` : '')

// Alerts (plan step 2.9): operational and security alerts for the managers whose area they are about. One event makes one alert; a manager marks it seen and then
// handled with a note. The server looks for new alerts every few minutes; "Check now" does it at once.
export function AlertsPage({ admin, me, onChanged }: { admin: AdminApi; me: Me; onChanged: () => void }) {
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const list = useLoad(useCallback(() => admin.alerts(category, status), [admin, category, status]))
  const action = useAction(() => {
    list.reload()
    onChanged()
  })
  const canHandle = can(me, ...Permissions.handleAlerts)
  const settings = useLoad(useCallback(() => admin.shiftAlertSettings(), [admin]))
  const [outcome, setOutcome] = useState<Record<string, string>>({})

  async function handle(alert: Alert) {
    const note = await askReason(t('web.alerts.handle'), t('web.alerts.notePrompt'), { danger: false })
    if (note) void action.run(() => admin.handleAlert(alert.id, note, reviewedAlertKinds.includes(alert.kind) ? (outcome[alert.id] ?? null) : null))
  }

  async function scan() {
    const result = await action.run(() => admin.scanAlerts())
    if (result) setMessage(t('web.alerts.scanned', { count: result.created }))
  }

  return (
    <section className="space-y-5 p-4 lg:p-6">
      <PageHead title={t('web.alerts.title')}>
        {settings.data && canHandle && (
          <button className="tool-button" onClick={() => { setMessage(null); setEditing(true) }}><SlidersHorizontal className="size-4" aria-hidden="true" />{t('web.alerts.shiftSettings')}</button>
        )}
        {canHandle && (
          <button className="tool-button" disabled={action.busy} onClick={() => void scan()}><RefreshCw className="size-4" aria-hidden="true" />{t('web.alerts.scan')}</button>
        )}
      </PageHead>
      <Tabs name="alerts" label={t('web.alerts.status')} value={status || 'all'} onChange={(id) => setStatus(id === 'all' ? '' : id)} items={statuses.map((s) => ({ id: s || 'all', label: s ? t(`web.alerts.status.${s}` as TextKey) : t('web.alerts.allStatuses') }))} />
      <div className="toolbar">
        <Field><select aria-label={t('web.alerts.category')} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t('web.alerts.allCategories')}</option>
          {['operational', 'security'].map((c) => <option key={c} value={c}>{t(`web.alerts.category.${c}` as TextKey)}</option>)}
        </select></Field>
      </div>
      {message && <p role="status" className="tile text-sm text-green-800">{message}</p>}
      {(list.error || action.error) && <p role="alert" className="text-sm text-red-700">{list.error ?? action.error}</p>}
      <TabPanel name="alerts" id={status || 'all'} active>
        {list.data?.length === 0 && <p className="panel p-6 text-slate-600">{t('web.alerts.none')}</p>}
        <ul className="space-y-3">
          {list.data?.map((a) => {
            const kind = t(`web.alerts.kind.${a.kind}` as TextKey)
            const reviewed = reviewedAlertKinds.includes(a.kind)
            const facts = evidence(a)
            const look = looks[a.severity] ?? looks.info
            const Icon = a.category === 'security' ? ShieldAlert : TriangleAlert
            return (
              <li key={a.id} className={`panel flex flex-wrap items-start gap-4 border-s-4 p-4 text-sm ${a.status === 'handled' ? '' : look.edge}`}>
                <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${a.status === 'handled' ? looks.info.well : look.well}`}><Icon className="size-5" strokeWidth={1.75} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1 basis-60 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h3 className="text-base">{kind}{detail(a)}</h3>
                    <Badge tone={statusTone[a.status]}>{t(`web.alerts.status.${a.status}` as TextKey)}</Badge>
                    {a.status !== 'handled' && <Badge tone={severityTone[a.severity]}>{t(`web.alerts.severity.${a.severity}` as TextKey)}</Badge>}
                    {a.handledOutcome && <Badge tone={outcomeTone[a.handledOutcome]}>{t(`web.alerts.outcome.${a.handledOutcome}` as TextKey)}</Badge>}
                  </div>
                  <p>
                    <bdi>{a.subjectEmail ?? ''}</bdi>
                    {a.customerCode ? <> · <bdi>{a.customerCode}</bdi> <bdi>{a.customerName ?? ''}</bdi></> : ''}
                  </p>
                  <p className="text-xs text-slate-600">{time.format(new Date(a.occurredAt))} · {t(`web.alerts.category.${a.category}` as TextKey)}</p>
                  {a.handledNote && <p><bdi>{a.handledNote}</bdi></p>}
                  {facts.length > 0 && (
                    <details className="text-xs text-slate-600">
                      <summary className="w-fit cursor-pointer">{t('web.alerts.evidence')}</summary>
                      <ul className="mt-2 flex flex-wrap gap-2">{facts.map((x) => <li key={x} dir="ltr" className="rounded bg-slate-100 px-2 py-0.5">{x}</li>)}</ul>
                    </details>
                  )}
                </div>
                {canHandle && a.status !== 'handled' && (
                  <div className="flex flex-wrap items-center gap-2">
                    {a.status === 'new' && (
                      <button className="rounded border px-3 py-1.5" aria-label={t('web.alerts.seeAction', { kind })} disabled={action.busy} onClick={() => void action.run(() => admin.seeAlert(a.id))}>
                        {t('web.alerts.see')}
                      </button>
                    )}
                    {reviewed && (
                      <select aria-label={t('web.alerts.outcomeFor', { kind })} value={outcome[a.id] ?? ''} onChange={(e) => setOutcome({ ...outcome, [a.id]: e.target.value })}>
                        <option value="">{t('web.alerts.outcome')}</option>
                        {['valid', 'suspicious', 'fraud'].map((o) => <option key={o} value={o}>{t(`web.alerts.outcome.${o}` as TextKey)}</option>)}
                      </select>
                    )}
                    <button className="bg-brand-700 px-3 py-1.5 text-white" aria-label={t('web.alerts.handleAction', { kind })} disabled={action.busy || (reviewed && !outcome[a.id])} onClick={() => handle(a)}>
                      {t('web.alerts.handle')}
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </TabPanel>
      {editing && settings.data && (
        <FormModal title={t('web.alerts.shiftSettings')} onClose={() => setEditing(false)}>
          <ShiftSettingsForm admin={admin} current={settings.data} onSaved={() => { settings.reload(); setEditing(false); setMessage(t('web.c360.saved')) }} />
        </FormModal>
      )}
    </section>
  )
}

// The sales manager sets how long the first part of a shift is and how many minutes in one place make an alert (plan step 4.33).
export function ShiftSettingsForm({ admin, current, onSaved }: { admin: AdminApi; current: ShiftAlertSettings; onSaved: () => void }) {
  const [hours, setHours] = useState(String(current.shiftWindowHours))
  const [minutes, setMinutes] = useState(String(current.stationaryMinutes))
  const action = useAction(onSaved)
  return (
    <form
      className="space-y-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        void action.run(() => admin.setShiftAlertSettings({ shiftWindowHours: Number(hours), stationaryMinutes: Number(minutes) }))
      }}
    >
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="grid gap-4">
        <Field><input type="number" aria-label={t('web.alerts.shiftHours')} min={1} max={12} value={hours} onChange={(e) => setHours(e.target.value)} /></Field>
        <Field><input type="number" aria-label={t('web.alerts.stationaryMinutes')} min={5} max={120} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
      </div>
      <div className="flex justify-end">
        <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy}>{t('web.places.save')}</button>
      </div>
    </form>
  )
}
