import { iraqTime } from '../components/when.ts'
import { Field } from '../components/Field.tsx'
import { useCallback, useState } from 'react'
import { AdminApi, can, Permissions, reviewedAlertKinds, type Alert, type Me, type ShiftAlertSettings } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { RefreshCw, Settings2 } from 'lucide-react'
import { FormModal } from '../components/Modal.tsx'
import { PageHead, Status } from '../components/PageHead.tsx'
import { Loaded } from '../components/States.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'

// Alerts (plan step 2.9): operational and security alerts for the managers whose area they are about. One event makes one alert; a manager marks it seen and then
// handled with a note. The server looks for new alerts every few minutes; "Check now" does it at once.
export function AlertsPage({ admin, me, onChanged }: { admin: AdminApi; me: Me; onChanged: () => void }) {
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('')
  const [scanned, setScanned] = useState<string | null>(null)
  const list = useLoad(useCallback(() => admin.alerts(category, status), [admin, category, status]))
  const action = useAction(() => {
    list.reload()
    onChanged()
  })
  const canHandle = can(me, ...Permissions.handleAlerts)
  const settings = useLoad(useCallback(() => admin.shiftAlertSettings(), [admin]))
  const [handling, setHandling] = useState<Alert | null>(null)
  const [setting, setSetting] = useState(false)

  async function handle(alert: Alert, note: string, outcome: string | null) {
    if (await action.run(async () => (await admin.handleAlert(alert.id, note, outcome), true))) setHandling(null)
  }

  async function scan() {
    const result = await action.run(() => admin.scanAlerts())
    if (result) setScanned(t('web.alerts.scanned', { count: result.created }))
  }

  // The evidence the scan kept, as short "name: value" pairs (numbers and times that were computed).
  const evidence = (a: Alert) => {
    if (!a.evidence) return ''
    try {
      return Object.entries(JSON.parse(a.evidence) as Record<string, unknown>)
        .map(([k, v]) => `${k}: ${typeof v === 'string' ? v.replace('T', ' ').slice(0, 19) : String(v)}`)
        .join(' · ')
    } catch {
      return ''
    }
  }
  const detail = (a: Alert) => (a.detail && (a.kind === 'visit_long_stay') ? ` (${t(`web.alerts.detail.${a.detail}` as TextKey)})` : a.detail ? ` (${a.detail})` : '')

  return (
    <section className="space-y-6 p-6 text-sm">
      <PageHead title={t('web.alerts.title')}>
        {canHandle && settings.data && <button className="tool-button" onClick={() => (setScanned(null), setSetting(true))}><Settings2 className="size-4" aria-hidden="true" />{t('web.alerts.shiftSettings')}</button>}
        {canHandle && <button className="tool-button" disabled={action.busy} onClick={() => void scan()}><RefreshCw className="size-4" aria-hidden="true" />{t('web.alerts.scan')}</button>}
      </PageHead>
      {scanned && <p role="status" className="tile text-green-800">{scanned}</p>}
      <Tabs name="alerts" label={t('web.alerts.status')} value={status} onChange={setStatus} items={['', 'new', 'seen', 'handled'].map((s) => ({ id: s, label: t(s ? (`web.alerts.status.${s}` as TextKey) : 'web.alerts.allStatuses') }))} />
      <TabPanel name="alerts" id={status} active className="space-y-4">
      <Field><select aria-label={t('web.alerts.category')} value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">{t('web.alerts.allCategories')}</option>
        {['operational', 'security'].map((c) => <option key={c} value={c}>{t(`web.alerts.category.${c}` as TextKey)}</option>)}
      </select></Field>
      {!handling && action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <Loaded load={list} none={t('web.alerts.none')}>{(all) => (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.alerts.kind')}</th>
              <th>{t('web.alerts.category')}</th>
              <th>{t('web.alerts.about')}</th>
              <th>{t('web.alerts.time')}</th>
              <th>{t('web.alerts.status')}</th>
              {canHandle && <th />}
            </tr>
          </thead>
          <tbody>
            {all.map((a) => {
              const kind = t(`web.alerts.kind.${a.kind}` as TextKey)
              return (
                <tr key={a.id} className={`border-b align-top ${a.status === 'handled' ? 'text-slate-500' : ''}`}>
                  <td className="py-2">
                    {kind}
                    {detail(a)}
                    {a.evidence && (
                      <details className="text-xs text-slate-600">
                        <summary>{t('web.alerts.evidence')}</summary>
                        {evidence(a)}
                      </details>
                    )}
                  </td>
                  <td>{t(`web.alerts.category.${a.category}` as TextKey)}</td>
                  <td>
                    {a.subjectEmail ?? ''}
                    {a.customerCode ? ` · ${a.customerCode} ${a.customerName ?? ''}` : ''}
                  </td>
                  <td className="whitespace-nowrap">{iraqTime().format(new Date(a.occurredAt))}</td>
                  <td>
                    <Status value={a.status}>{t(`web.alerts.status.${a.status}` as TextKey)}</Status>
                    {a.handledOutcome ? ` · ${t(`web.alerts.outcome.${a.handledOutcome}` as TextKey)}` : ''}
                    {a.handledNote ? ` · ${a.handledNote}` : ''}
                  </td>
                  {canHandle && (
                    <td className="whitespace-nowrap py-2 text-end [&>button]:ms-2">
                      {a.status === 'new' && (
                        <button className="rounded border px-2 py-1" aria-label={t('web.alerts.seeAction', { kind })} disabled={action.busy} onClick={() => void action.run(() => admin.seeAlert(a.id))}>
                          {t('web.alerts.see')}
                        </button>
                      )}
                      {a.status !== 'handled' && (
                        <button className="rounded border px-2 py-1" aria-label={t('web.alerts.handleAction', { kind })} onClick={() => setHandling(a)}>
                          {t('web.alerts.handle')}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}</Loaded>
      </TabPanel>
      {setting && settings.data && (
        <FormModal title={t('web.alerts.shiftSettings')} onClose={() => setSetting(false)}>
          <ShiftSettingsForm admin={admin} current={settings.data} onSaved={() => (settings.reload(), setSetting(false), setScanned(t('web.state.saved')))} />
        </FormModal>
      )}
      {handling && <HandleForm key={handling.id} alert={handling} busy={action.busy} error={action.error} onSave={(note, outcome) => void handle(handling, note, outcome)} onClose={() => setHandling(null)} />}
    </section>
  )
}

// What was found and what was done: the note is needed always, the result of the review for the security kinds (the audit keeps both).
function HandleForm({ alert, busy, error, onSave, onClose }: { alert: Alert; busy: boolean; error: string | null; onSave: (note: string, outcome: string | null) => void; onClose: () => void }) {
  const [note, setNote] = useState('')
  const [outcome, setOutcome] = useState('')
  const reviewed = reviewedAlertKinds.includes(alert.kind)
  const kind = t(`web.alerts.kind.${alert.kind}` as TextKey)
  return (
    <FormModal title={t('web.alerts.handleAction', { kind })} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (note.trim() && (!reviewed || outcome)) onSave(note.trim(), reviewed ? outcome : null) }}>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <p className="text-slate-600">{[alert.subjectEmail, alert.customerCode && `${alert.customerCode} ${alert.customerName ?? ''}`, alert.occurredAt.slice(0, 16).replace('T', ' ')].filter(Boolean).join(' · ')}</p>
        {reviewed && (
          <Field wide><select aria-label={t('web.alerts.outcomeFor', { kind })} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">{t('web.alerts.outcome')}</option>
            {['valid', 'suspicious', 'fraud'].map((o) => <option key={o} value={o}>{t(`web.alerts.outcome.${o}` as TextKey)}</option>)}
          </select></Field>
        )}
        <Field wide><textarea aria-label={t('web.alerts.notePrompt')} rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="border px-4 py-2" onClick={onClose}>{t('web.ask.cancel')}</button>
          <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={busy || !note.trim() || (reviewed && !outcome)}>{t('web.alerts.handle')}</button>
        </div>
      </form>
    </FormModal>
  )
}

// The sales manager sets how long the first part of a shift is and how many minutes in one place make an alert (plan step 4.33).
export function ShiftSettingsForm({ admin, current, onSaved }: { admin: AdminApi; current: ShiftAlertSettings; onSaved: () => void }) {
  const [hours, setHours] = useState(String(current.shiftWindowHours))
  const [minutes, setMinutes] = useState(String(current.stationaryMinutes))
  const action = useAction(onSaved)
  return (
    <form
      className="grid gap-4 text-sm sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        void action.run(() => admin.setShiftAlertSettings({ shiftWindowHours: Number(hours), stationaryMinutes: Number(minutes) }))
      }}
    >
      <label>
        {t('web.alerts.shiftHours')}
        <input type="number" min={1} max={12} value={hours} onChange={(e) => setHours(e.target.value)} />
      </label>
      <label>
        {t('web.alerts.stationaryMinutes')}
        <input type="number" min={5} max={120} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
      </label>
      {action.error && <span role="alert" className="text-red-700 sm:col-span-2">{action.error}</span>}
      <div className="text-end sm:col-span-2"><button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy}>
        {t('web.places.save')}
      </button></div>
    </form>
  )
}
