import { useCallback, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { can, Permissions, type AdminApi, type Integrity, type Me, type OpeningReport } from '../api/admin.ts'
import { parseMoney } from '../pages/moneyInput.ts'
import { t, type TextKey } from '../i18n.ts'
import { ask, confirmAction } from './ask.tsx'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { accountLabel, accountName } from './ledger.ts'
import { amount, money } from './money.ts'
import { PageHead } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { LoadFailed, LoadState, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { iraqTime } from './when.ts'

/** On the overview: whether the books are written by themselves, and the way to start them (plan step 5.160). */
export function AccountingState({ admin, me, onPrepare, onCompare }: { admin: AdminApi; me: Me; onPrepare: () => void; onCompare: () => void }) {
  const settings = useLoad(useCallback(() => admin.accountingSettings(), [admin]))
  if (!settings.data) return null   // the page works without this line; its own parts tell when the server does not answer
  const { postingEnabled, startDate } = settings.data
  return (
    <div className="tile flex flex-wrap items-center justify-between gap-3 text-sm">
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-center gap-2 font-semibold">{t('web.acc.posting')}<Badge tone={postingEnabled ? 'good' : 'neutral'}>{t(postingEnabled ? 'web.acc.on' : 'web.acc.off')}</Badge>
          {postingEnabled && startDate && <span className="font-normal text-slate-600">{t('web.integrity.since', { date: `\u2066${startDate}\u2069` })}</span>}</p>
        {!postingEnabled && <p className="text-slate-600">{t('web.start.notYetHint')}</p>}
      </div>
      <span className="flex flex-wrap gap-2">
        <button type="button" className="tool-button" onClick={onCompare}>{t('web.integrity.title')}</button>
        {!postingEnabled && can(me, ...Permissions.manageFinance) && <button type="button" className="tool-button bg-brand-700" onClick={onPrepare}>{t('web.start.open')}</button>}
      </span>
    </div>
  )
}

/** The page of the start: count the money, see what is missing and what the opening entry will be, then start. Nothing is written before the last button. */
export function StartAccounting({ admin, onClose, onStarted }: { admin: AdminApi; onClose: () => void; onStarted: () => void }) {
  const accounts = useLoad(useCallback(() => admin.moneyAccounts(), [admin]))
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [report, setReport] = useState<OpeningReport | null>(null)
  const action = useAction()
  const active = (accounts.data ?? []).filter((a) => a.isActive)
  const read = active.filter((a) => typed[a.id]?.trim()).map((a) => {
    const text = typed[a.id]!.trim()
    const minus = /^[-−]/.test(text)   // an account at the bank can be overdrawn
    const value = Number(text) === 0 || /^[0۰٠]+$/.test(text) ? 0 : parseMoney(text.replace(/^[-−]\s*/, ''), a.currency).value
    return { accountId: a.id, balance: value === undefined ? undefined : minus ? -value : value }
  })
  const wrong = read.filter((x) => x.balance === undefined).map((x) => x.accountId)
  const counted = () => read.map((x) => ({ accountId: x.accountId, balance: x.balance! }))

  const check = async () => { const got = await action.run(() => admin.openingPreview(counted())); if (got) setReport(got) }
  const start = async () => {
    if (!await confirmAction({ title: t('web.start.go'), text: t('web.start.sure'), confirm: t('web.start.go') })) return
    if (await action.run(async () => (await admin.startAccounting(counted()), true))) onStarted()
  }
  const blocked = report?.problems.some((p) => p.blocking)
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.start.title')} note={t('web.start.notYetHint')}>
        <button type="button" className="tool-button" onClick={onClose}><ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />{t('web.ask.back')}</button>
      </PageHead>
      <Block title={t('web.start.step1')} hint={t('web.start.step1Hint')}>
        <LoadState load={accounts} empty={t('web.start.noAccounts')} />
        {active.length > 0 && (
          <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.start.step1')}>
            <thead><tr><th>{t('web.soon.accountName')}</th><th>{t('web.start.counted')}</th><th>{t('web.start.inBooks')}</th></tr></thead>
            <tbody>{active.map((a) => (
              <tr key={a.id}>
                <td className="font-semibold">{a.name}</td>
                <td><Field problem={wrong.includes(a.id) ? t('web.money.invalid') : null}><input aria-label={`${t('web.start.counted')} · ${a.name} · ${a.currency}`} className="min-w-36" inputMode="decimal" dir="ltr" placeholder={a.currency} value={typed[a.id] ?? ''}
                  onChange={(e) => { setReport(null); setTyped({ ...typed, [a.id]: e.target.value }) }} /></Field></td>
                <td className="whitespace-nowrap">{money(a.balance, a.currency)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
        <button type="button" className="tool-button bg-brand-700" disabled={action.busy || wrong.length > 0 || !accounts.data} onClick={() => void check()}>{t('web.start.check')}</button>
      </Block>
      {report && <>
        <Block title={t('web.start.step2')}>
          {report.problems.length === 0 && <p className="text-sm text-green-800">{t('web.start.allGood')}</p>}
          <ul className="space-y-2 text-sm">{report.problems.map((p) => (
            <li key={p.key} className="flex flex-wrap items-baseline gap-2"><Badge tone={p.blocking ? 'bad' : 'warn'}>{t(p.blocking ? 'web.start.blocking' : 'web.start.warning')}</Badge>
              <span>{t(`web.start.problem.${p.key}`, { count: p.count, detail: `\u2068${p.detail ?? ''}\u2069` })}</span></li>
          ))}</ul>
        </Block>
        <Block title={t('web.start.step3')} hint={t('web.start.step3Hint')}>
          {report.lines.length === 0 ? <p className="text-sm text-slate-600">{t('web.start.noLines')}</p> : (
            <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.start.step3')}>
              <thead><tr><th>{t('web.soon.account')}</th><th>{t('web.soon.debit')}</th><th>{t('web.soon.credit')}</th><th>{t('web.gl.original')}</th></tr></thead>
              <tbody>
                {report.lines.map((l) => (
                  <tr key={l.accountId + l.currency}><td>{accountLabel(l)}</td><td>{l.base > 0 ? amount(l.base) : ''}</td><td>{l.base < 0 ? amount(-l.base) : ''}</td>
                    <td className="whitespace-nowrap">{l.currency === 'IQD' ? '—' : money(l.amount, l.currency)}</td></tr>
                ))}
                {report.capital !== 0 && <tr className="bg-brand-50 font-semibold"><td>{accountName(null, 'capital')}</td><td>{report.capital < 0 ? amount(-report.capital) : ''}</td><td>{report.capital > 0 ? amount(report.capital) : ''}</td><td /></tr>}
              </tbody>
            </table></div>
          )}
          {blocked ? <p className="text-sm text-amber-800">{t('web.start.fixFirst')}</p>
            : <button type="button" className="tool-button bg-brand-700" disabled={action.busy} onClick={() => void start()}>{t('web.start.go')}</button>}
        </Block>
      </>}
    </section>
  )
}

/** The books beside the lists of the program, what wants a look, and the history of starting and stopping. */
export function IntegrityReport({ admin, me, onEntry }: { admin: AdminApi; me: Me; onEntry: (id: string) => void }) {
  const load = useLoad(useCallback(() => admin.integrity(), [admin]))
  const action = useAction(load.reload)
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!load.data) return <Skeleton />
  const report = load.data
  const stop = async () => {
    const values = await ask({ title: t('web.integrity.stop'), text: t('web.integrity.stopText'), confirm: t('web.integrity.stop'), danger: true, fields: [{ label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 }] })
    if (values) void action.run(() => admin.stopAccounting(values[0]!))
  }
  return (
    <>
      <Block title={t('web.integrity.title')} hint={t(report.started ? 'web.integrity.hint' : 'web.start.notYetHint')}
        end={<Badge tone={!report.started ? 'neutral' : report.agrees ? 'good' : 'bad'}>{t(!report.started ? 'web.start.notYet' : report.agrees ? 'web.integrity.agrees' : 'web.integrity.differs')}</Badge>}>
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.integrity.title')}>
          <thead><tr><th>{t('web.soon.account')}</th><th>{t('web.integrity.program')}</th><th>{t('web.start.inBooks')}</th><th>{t('web.integrity.difference')}</th></tr></thead>
          <tbody>{report.rows.map((r) => (
            <tr key={r.systemKey + r.currency}>
              <td>{accountName(null, r.systemKey)} · {r.currency}</td><td className="whitespace-nowrap">{side(r.program, r.currency)}</td><td className="whitespace-nowrap">{side(r.books, r.currency)}</td>
              <td className={`whitespace-nowrap ${report.started && Math.abs(r.difference) >= 1 ? 'font-semibold text-red-700' : ''}`}>{Math.abs(r.difference) < 0.0005 ? '—' : side(r.difference, r.currency)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Block>
      {report.notes.length > 0 && (
        <Block title={t('web.integrity.notes')}>
          <ul className="list-disc space-y-1 ps-5 text-sm">{report.notes.map((n) => <li key={n.key + n.currency}>{t(`web.integrity.note.${n.key}`, { count: n.count, amount: money(n.amount ?? 0, n.currency ?? 'IQD') })}</li>)}</ul>
        </Block>
      )}
      {(report.history.length > 0 || report.started) && (
        <Block title={t('web.integrity.history')} end={report.started && can(me, ...Permissions.manageFinance) && <button type="button" className="tool-button danger-button" disabled={action.busy} onClick={() => void stop()}>{t('web.integrity.stop')}</button>}>
          {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
          <ul className="space-y-2 text-sm">{report.history.map((h) => <HistoryLine key={h.id} line={h} onEntry={onEntry} />)}</ul>
        </Block>
      )}
    </>
  )
}

const side = (value: number, currency: string) => (value === 0 ? money(0, currency) : `${money(Math.abs(value), currency)} ${t(value > 0 ? 'web.soon.debit' : 'web.soon.credit')}`)

function HistoryLine({ line, onEntry }: { line: Integrity['history'][number]; onEntry: (id: string) => void }) {
  return (
    <li className="border-b pb-2">
      <span className="flex flex-wrap items-center gap-2"><Badge tone={line.action === 'started' ? 'good' : 'warn'}>{t(`web.integrity.action.${line.action}` as TextKey)}</Badge>
        {line.entryId && <button type="button" className="text-brand-800 underline" onClick={() => onEntry(line.entryId!)}><bdi dir="ltr">{line.entryNumber}</bdi></button>}<span>{line.reason}</span></span>
      <span className="text-slate-600"><bdi dir="ltr">{line.actor ?? '—'}</bdi> · {iraqTime().format(new Date(line.at))}</span>
    </li>
  )
}
