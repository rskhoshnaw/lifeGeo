import { confirmAction } from './ask.tsx'
import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, type KpiReport, type ReportRun, type SavedReport, type SaveReport } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { AddButton, Card } from './PageHead.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { iraqTime } from './when.ts'

const ranges = ['yesterday', 'last_7_days', 'last_30_days', 'this_month', 'last_month', 'fixed']
const frequencies = ['none', 'daily', 'weekly', 'monthly']
const weekdays = [1, 2, 3, 4, 5, 6, 7]
const time = iraqTime()
const when = (iso: string) => time.format(new Date(iso))   // the schedule is set in Iraq time, so the next run is shown in it too

export interface ReportFilter {
  from: string
  to: string
  regionId: string
  teamId: string
  customerType: string
}

// The same definition again with another schedule state (used to pause and resume).
const definition = (r: SavedReport, isActive: boolean): SaveReport => ({
  name: r.name,
  range: r.range,
  ...(r.from ? { from: r.from } : {}),
  ...(r.to ? { to: r.to } : {}),
  ...(r.regionId ? { regionId: r.regionId } : {}),
  ...(r.teamId ? { teamId: r.teamId } : {}),
  ...(r.customerType ? { customerType: r.customerType } : {}),
  ...(r.schedule ? { schedule: { frequency: r.schedule.frequency, ...(r.schedule.weekday ? { weekday: r.schedule.weekday } : {}), ...(r.schedule.dayOfMonth ? { dayOfMonth: r.schedule.dayOfMonth } : {}), hour: r.schedule.hour, isActive } } : {}),
})

// Saved and scheduled reports (plan step 3.2, part 1): the filters above are saved under a name, run any time, and may repeat every day, week or month at an Iraq
// hour. Each run keeps its whole result; opening one shows it in the report above. Everybody sees only their own reports.
// filterText: the region, team and customer type of the page in words, so the form says what will be saved.
export function SavedReports({ admin, filter, filterText, onOpen }: { admin: AdminApi; filter: ReportFilter; filterText: string; onOpen: (report: KpiReport) => void }) {
  const list = useLoad(useCallback(() => admin.savedReports(), [admin]))
  const action = useAction(list.reload)
  const saving = useAction(list.reload)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [range, setRange] = useState('last_7_days')
  const [frequency, setFrequency] = useState('none')
  const [hour, setHour] = useState(8)
  const [weekday, setWeekday] = useState(1)
  const [dayOfMonth, setDayOfMonth] = useState(1)
  const [runs, setRuns] = useState<{ report: SavedReport; items: ReportRun[] } | null>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    const body: SaveReport = {
      name: name.trim(),
      range,
      ...(range === 'fixed' ? { from: filter.from, to: filter.to } : {}),
      ...(filter.regionId ? { regionId: filter.regionId } : {}),
      ...(filter.teamId ? { teamId: filter.teamId } : {}),
      ...(filter.customerType ? { customerType: filter.customerType } : {}),
      ...(frequency === 'none' ? {} : { schedule: { frequency, hour, isActive: true, ...(frequency === 'weekly' ? { weekday } : {}), ...(frequency === 'monthly' ? { dayOfMonth } : {}) } }),
    }
    const done = await saving.run(async () => (await admin.saveReport(body), true))
    if (!done) return
    setName('')
    setCreating(false)
  }

  async function run(report: SavedReport) {
    const detail = await action.run(() => admin.runSavedReport(report.id))
    if (detail?.report) onOpen(detail.report)
  }

  async function showRuns(report: SavedReport) {
    const items = await action.run(() => admin.savedReportRuns(report.id))
    if (items) setRuns({ report, items })
  }

  async function open(id: string, runId: string) {
    const detail = await action.run(() => admin.savedReportRun(id, runId))
    if (!detail?.report) return
    setRuns(null)
    onOpen(detail.report)
  }

  async function remove(report: SavedReport) {
    if (await confirmAction({ title: t('web.saved.confirmDelete', { name: report.name }), confirm: t('web.ask.yes'), danger: true })) void action.run(() => admin.deleteSavedReport(report.id))
  }

  return (
    <Card title={t('web.saved.title')} actions={<AddButton label={t('web.saved.new')} onClick={() => setCreating(true)} />}>
      {(list.error || action.error) && <p role="alert" className="text-sm text-red-700">{list.error ?? action.error}</p>}
      {list.data?.length === 0 && <p className="text-sm text-slate-600">{t('web.saved.none')}</p>}
      {list.data && list.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr>
              <th>{t('web.saved.name')}</th>
              <th>{t('web.saved.range')}</th>
              <th>{t('web.saved.schedule')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td>{t(`web.saved.range.${r.range}` as TextKey)}{r.from && r.to && <span className="block whitespace-nowrap text-xs text-slate-600"><bdi dir="ltr">{r.from} – {r.to}</bdi></span>}</td>
                <td className="whitespace-nowrap">
                  {t(`web.saved.schedule.${r.schedule?.frequency ?? 'none'}` as TextKey)}
                  {r.schedule && <> · <bdi>{String(r.schedule.hour).padStart(2, '0')}:00</bdi></>}
                  {r.schedule && (r.schedule.isActive && r.schedule.nextRunAt
                    ? <span className="block text-xs text-slate-600">{t('web.saved.nextRun')}: {when(r.schedule.nextRunAt)}</span>
                    : <span className="ms-2"><Badge tone="warn">{t('web.saved.paused')}</Badge></span>)}
                </td>
                <td>
                  <div className="flex justify-end gap-2 whitespace-nowrap">
                    <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => void run(r)}>{t('web.saved.run')}</button>
                    <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => void showRuns(r)}>{t('web.saved.results')}</button>
                    {r.schedule && (
                      <button className="rounded border px-3 py-1" disabled={action.busy} onClick={() => void action.run(() => admin.updateSavedReport(r.id, definition(r, !r.schedule!.isActive)))}>
                        {r.schedule.isActive ? t('web.saved.pause') : t('web.saved.resume')}
                      </button>
                    )}
                    <button className="rounded border px-3 py-1 text-red-700" disabled={action.busy} onClick={() => remove(r)}>{t('web.saved.delete')}</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {creating && (
        <FormModal title={t('web.saved.new')} onClose={() => setCreating(false)}>
          <form className="space-y-4 text-sm" onSubmit={(e) => void save(e)}>
            {saving.error && <p role="alert" className="text-red-700">{saving.error}</p>}
            <p className="tile">
              {t('web.saved.filters')} <span className="font-medium">{range === 'fixed' && <><bdi dir="ltr">{filter.from} – {filter.to}</bdi> · </>}{filterText}</span>
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid sm:col-span-2"><Field><input aria-label={t('web.saved.name')} value={name} required maxLength={100} onChange={(e) => setName(e.target.value)} /></Field></div>
              <Field><select aria-label={t('web.saved.range')} value={range} onChange={(e) => setRange(e.target.value)}>
                {ranges.map((r) => <option key={r} value={r}>{t(`web.saved.range.${r}` as TextKey)}</option>)}
              </select></Field>
              <Field><select aria-label={t('web.saved.schedule')} value={frequency} onChange={(e) => setFrequency(e.target.value)}>
                {frequencies.map((f) => <option key={f} value={f}>{t(`web.saved.schedule.${f}` as TextKey)}</option>)}
              </select></Field>
              {frequency === 'weekly' && (
                <Field><select aria-label={t('web.saved.weekday')} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                  {weekdays.map((d) => <option key={d} value={d}>{t(`web.saved.day.${d}` as TextKey)}</option>)}
                </select></Field>
              )}
              {frequency === 'monthly' && (
                <Field><input type="number" aria-label={t('web.saved.dayOfMonth')} min={1} max={28} value={dayOfMonth} onChange={(e) => setDayOfMonth(Math.min(28, Math.max(1, Number(e.target.value) || 1)))} /></Field>
              )}
              {frequency !== 'none' && (
                <Field><input type="number" aria-label={t('web.saved.hour')} min={0} max={23} value={hour} onChange={(e) => setHour(Math.min(23, Math.max(0, Number(e.target.value) || 0)))} /></Field>
              )}
            </div>
            <div className="flex justify-end">
              <button className="bg-brand-700 px-4 py-2 text-white" disabled={saving.busy || !name.trim()}>{t('web.saved.save')}</button>
            </div>
          </form>
        </FormModal>
      )}

      {runs && (
        <FormModal title={`${t('web.saved.results')}: ${runs.report.name}`} wide onClose={() => setRuns(null)}>
          {action.error && <p role="alert" className="mb-3 text-sm text-red-700">{action.error}</p>}
          <ul className="space-y-2 text-sm">
            {runs.items.map((x) => (
              <li key={x.id} className="tile flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="font-medium">{when(x.ranAt)}</span>
                <Badge tone={x.status === 'failed' ? 'bad' : 'good'}>{t(`web.saved.status.${x.status}` as TextKey)}</Badge>
                <span className="text-slate-600">{t(`web.saved.trigger.${x.trigger}` as TextKey)}</span>
                <bdi dir="ltr" className="text-slate-600">{x.from} – {x.to}</bdi>
                {x.status === 'ok' && (
                  <button className="ms-auto rounded border px-3 py-1" disabled={action.busy} onClick={() => void open(runs.report.id, x.id)}>{t('web.saved.open')}</button>
                )}
              </li>
            ))}
            {runs.items.length === 0 && <li className="text-slate-600">{t('web.reports.none')}</li>}
          </ul>
        </FormModal>
      )}
    </Card>
  )
}
