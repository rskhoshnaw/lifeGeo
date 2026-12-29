import { ClosingPreview } from '../components/ClosingPreview.tsx'
import { useCallback, useState, type FormEvent } from 'react'
import { can, iraqToday, Permissions, type AccountingSettings, type AdminApi, type ExchangeRate, type FiscalPeriod, type Me } from '../api/admin.ts'
import { ask } from '../components/ask.tsx'
import { Badge } from '../components/Badge.tsx'
import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { amount } from '../components/money.ts'
import { Facts } from '../components/PageHead.tsx'
import { Block } from '../components/Planned.tsx'
import { LoadFailed, LoadState, NoAccess, Skeleton } from '../components/states.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { t, type TextKey } from '../i18n.ts'
import { parseMoney } from './moneyInput.ts'

const pageSize = 20

/** The part of the settings that belongs to the books (step 5.147): the company on the papers, or the rate and the financial year. */
export function AccountingPart({ admin, me, part }: { admin: AdminApi; me: Me; part: 'company' | 'currency' }) {
  const allowed = can(me, ...Permissions.finance)
  return allowed ? <Loaded admin={admin} manage={can(me, ...Permissions.manageFinance)} part={part} /> : <NoAccess text={t('web.acc.noAccess')} />
}

function Loaded({ admin, manage, part }: { admin: AdminApi; manage: boolean; part: 'company' | 'currency' }) {
  const settings = useLoad(useCallback(() => admin.accountingSettings(), [admin]))
  if (settings.error) return settings.problem === 'forbidden' ? <NoAccess text={settings.error} /> : <LoadFailed message={settings.error} onRetry={settings.reload} />
  if (!settings.data) return <Skeleton />
  if (part === 'company') return <CompanyForm admin={admin} manage={manage} settings={settings.data} />
  return (
    <>
      <Block title={t('web.acc.state')} hint={t('web.acc.stateHint')}>
        <Facts items={[
          [t('web.soon.baseCurrency'), settings.data.company.baseCurrency],
          [t('web.acc.posting'), <OnOff key="p" on={settings.data.postingEnabled} />],
          [t('web.acc.tax'), <OnOff key="t" on={settings.data.taxEnabled} />],
        ]} />
      </Block>
      <Rates admin={admin} manage={manage} current={settings.data.currentRate} onAdded={settings.reload} />
      <FiscalYear admin={admin} manage={manage} />
    </>
  )
}

const OnOff = ({ on }: { on: boolean }) => <Badge tone={on ? 'good' : 'neutral'}>{t(on ? 'web.acc.on' : 'web.acc.off')}</Badge>

const companyFields: [key: 'legalName' | 'taxNumber' | 'phone' | 'city' | 'address', label: TextKey, max: number][] = [
  ['legalName', 'web.soon.legalName', 200], ['taxNumber', 'web.soon.taxNumber', 60], ['phone', 'web.wholesaler.phone', 60], ['city', 'web.stock.city', 80], ['address', 'web.acc.address', 200],
]

function CompanyForm({ admin, manage, settings }: { admin: AdminApi; manage: boolean; settings: AccountingSettings }) {
  const [value, setValue] = useState(() => Object.fromEntries(companyFields.map(([key]) => [key, settings.company[key] ?? ''])) as Record<(typeof companyFields)[number][0], string>)
  const [saved, setSaved] = useState(false)
  const action = useAction()

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    const clean = (text: string) => text.trim() || null
    const done = await action.run(async () => (await admin.saveAccountingCompany({
      legalName: value.legalName.trim(), taxNumber: clean(value.taxNumber), phone: clean(value.phone), city: clean(value.city), address: clean(value.address),
    }), true))
    if (done) setSaved(true)
  }

  return (
    <Block title={t('web.acc.company')} hint={t('web.soon.setCompanyHint')}>
      <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
        {companyFields.map(([key, label, max]) => (
          <Field key={key} wide={key === 'address'}>
            <input aria-label={t(label)} maxLength={max} required={key === 'legalName'} disabled={!manage} value={value[key]} onChange={(e) => { setSaved(false); setValue({ ...value, [key]: e.target.value }) }} />
          </Field>
        ))}
        {action.error && <p role="alert" className="text-red-700 sm:col-span-2">{action.error}</p>}
        {manage
          ? <div className="sm:col-span-2"><button className="rounded bg-brand-700 px-3 py-1 text-white disabled:opacity-50" disabled={action.busy || !value.legalName.trim()}>{t('web.places.save')}</button></div>
          : <p className="text-slate-600 sm:col-span-2">{t('web.acc.readOnly')}</p>}
        {saved && <p role="status" className="text-green-800 sm:col-span-2">{t('web.c360.saved')}</p>}
      </form>
    </Block>
  )
}

function Rates({ admin, manage, current, onAdded }: { admin: AdminApi; manage: boolean; current: ExchangeRate | null; onAdded: () => void }) {
  const [adding, setAdding] = useState(false)
  const [older, setOlder] = useState<ExchangeRate[]>([])
  const [full, setFull] = useState(true)   // whether the last page read was a full one, so there may be more
  const first = useLoad(useCallback(() => admin.exchangeRates(), [admin]))
  const more = useAction()
  const rows = [...(first.data ?? []), ...older]
  const next = async () => {
    const page = await more.run(() => admin.exchangeRates(rows[rows.length - 1]!.id))
    if (page) { setOlder([...older, ...page]); setFull(page.length === pageSize) }
  }
  const added = () => { setAdding(false); setOlder([]); setFull(true); first.reload(); onAdded() }

  return (
    <Block title={t('web.acc.rates')} hint={t('web.acc.ratesHint')}
      end={manage && <button className="rounded bg-brand-700 px-3 py-1 text-sm text-white" onClick={() => setAdding(true)}>{t('web.acc.rateAdd')}</button>}>
      <Facts items={[[t('web.acc.rateNow'), current ? <span key="r"><bdi dir="ltr">1 USD = {amount(current.rate)} IQD</bdi> · <bdi dir="ltr">{current.date}</bdi></span> : t('web.acc.rateNone')]]} />
      <LoadState load={first} />
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.acc.rates')}>
          <thead><tr><th>{t('web.payments.date')}</th><th>{t('web.soon.exchangeRate')}</th><th>{t('web.payments.note')}</th><th>{t('web.acc.by')}</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><bdi dir="ltr" className="whitespace-nowrap">{r.date}</bdi></td><td><bdi dir="ltr">{amount(r.rate)}</bdi></td><td>{r.note ?? '—'}</td>
              <td><bdi dir="ltr">{r.createdBy ?? '—'}</bdi> · {iraqTime().format(new Date(r.createdAt))}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {more.error && <p role="alert" className="text-sm text-red-700">{more.error}</p>}
      {full && rows.length >= pageSize && <button className="rounded border px-3 py-1 text-sm" disabled={more.busy} onClick={() => void next()}>{t('web.acc.more')}</button>}
      {adding && <FormModal title={t('web.acc.rateAdd')} onClose={() => setAdding(false)}><RateForm admin={admin} onAdded={added} /></FormModal>}
    </Block>
  )
}

function RateForm({ admin, onAdded }: { admin: AdminApi; onAdded: () => void }) {
  const today = iraqToday()
  const [date, setDate] = useState(today)
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const action = useAction()
  const rate = parseMoney(text, 'USD').value   // two decimals are allowed, as for dollars
  const good = rate !== undefined && rate >= 100 && rate <= 10_000

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!good) return
    if (await action.run(async () => (await admin.addExchangeRate(date, rate, note.trim() || null), true))) onAdded()
  }

  return (
    <form className="grid gap-4 text-sm" onSubmit={(e) => void submit(e)}>
      <Field><input type="date" aria-label={t('web.payments.date')} required max={today} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <Field problem={text.trim() && !good ? t('web.acc.rateProblem') : null}>
        <input aria-label={t('web.soon.exchangeRate')} inputMode="decimal" dir="ltr" required value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      {good && <p className="text-slate-600"><bdi dir="ltr">1 USD = {amount(rate)} IQD</bdi></p>}
      <Field><input aria-label={t('web.payments.note')} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div><button className="rounded bg-brand-700 px-3 py-1 text-white disabled:opacity-50" disabled={action.busy || !good || !date}>{t('web.places.save')}</button></div>
    </form>
  )
}

function FiscalYear({ admin, manage }: { admin: AdminApi; manage: boolean }) {
  const now = Number(iraqToday().slice(0, 4))
  const [year, setYear] = useState(now)
  const periods = useLoad(useCallback(() => admin.fiscalPeriods(year), [admin, year]))
  const events = useLoad(useCallback(() => admin.periodEvents(year), [admin, year]))
  const action = useAction(() => { periods.reload(); events.reload() })
  // While another year is loading the old rows are still there: they are not shown under the new year.
  const rows = periods.data?.filter((p) => p.year === year) ?? []
  const history = events.data?.filter((e) => e.year === year) ?? []
  // The one month that can change next in each direction; the server also knows the months of the other years and has the last word.
  const today = iraqToday()
  const toClose = rows.find((p) => p.status === 'open')
  const toReopen = [...rows].reverse().find((p) => p.status === 'closed')

  async function change(period: FiscalPeriod, close: boolean) {
    // A reader without the drafts still may close: the count is only a reminder.
    const drafts = close ? await admin.journalDrafts().then((all) => all.filter((d) => d.date >= period.startsOn && d.date <= period.endsOn).length, () => 0) : 0
    const values = await ask({
      title: t(close ? 'web.acc.closeOf' : 'web.acc.reopenOf', { month: period.month, year: period.year }), confirm: t(close ? 'web.acc.close' : 'web.acc.reopen'), danger: true,
      text: close && <>{t('web.acc.closeText')}{drafts > 0 && <strong className="block text-amber-800">{t('web.acc.closeDrafts', { count: drafts })}</strong>}<ClosingPreview admin={admin} periodId={period.id} /></>,
      fields: [{ label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 }],
    })
    if (values) void action.run(() => admin.setPeriod(period.id, close, values[0]!))
  }
  return (
    <Block title={t('web.soon.fiscalYear')} hint={t('web.acc.yearHint')}
      end={<Field><select aria-label={t('web.soon.fiscalYear')} value={year} onChange={(e) => setYear(Number(e.target.value))}>{[now + 1, now, now - 1].map((y) => <option key={y} value={y}>{y}</option>)}</select></Field>}>
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      <LoadState load={periods} />
      {periods.data && !periods.error && rows.length === 0 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p>{t('web.acc.yearMissing', { year })}</p>
          {manage && <button className="rounded bg-brand-700 px-3 py-1 text-white disabled:opacity-50" disabled={action.busy} onClick={() => void action.run(() => admin.createFiscalYear(year))}>{t('web.acc.yearOpen', { year })}</button>}
        </div>
      )}
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.fiscalYear')}>
          <thead><tr><th>{t('web.acc.month')}</th><th>{t('web.acc.periodState')}</th>{manage && <th />}<th>{t('web.acc.from')}</th><th>{t('web.acc.to')}</th></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id}>
              <td>{p.month}</td><td><Badge tone={p.status === 'open' ? 'good' : 'neutral'}>{t(`web.acc.period.${p.status}`)}</Badge></td>
              {manage && <td>
                {p === toClose && p.endsOn < today && <button className="tool-button" disabled={action.busy} onClick={() => void change(p, true)}>{t('web.acc.close')}</button>}
                {p === toReopen && <button className="tool-button" disabled={action.busy} onClick={() => void change(p, false)}>{t('web.acc.reopen')}</button>}
              </td>}
              <td><bdi dir="ltr" className="whitespace-nowrap">{p.startsOn}</bdi></td><td><bdi dir="ltr" className="whitespace-nowrap">{p.endsOn}</bdi></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {rows.length > 0 && <p className="text-sm text-slate-600">{t('web.acc.orderHint')}</p>}
      {events.error && <LoadFailed message={events.error} onRetry={events.reload} />}
      {history.length > 0 && (
        <div className="space-y-2">
          <h4 className="font-semibold">{t('web.acc.history')}</h4>
          <ul className="space-y-2 text-sm">{history.map((e) => (
            <li key={e.id} className="border-b pb-2">
              <span className="flex flex-wrap items-center gap-2">{t('web.acc.month')} {e.month}<Badge tone={e.action === 'closed' ? 'neutral' : 'warn'}>{t(`web.acc.event.${e.action}`)}</Badge><span>{e.reason}</span></span>
              <span className="text-slate-600"><bdi dir="ltr">{e.actor ?? '—'}</bdi> · {iraqTime().format(new Date(e.at))}</span>
            </li>
          ))}</ul>
        </div>
      )}
    </Block>
  )
}
