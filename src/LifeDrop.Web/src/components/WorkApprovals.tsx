import { useCallback, useState } from 'react'
import { type AdminApi, type NewWorkRequest, type WorkRequest } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge, type Tone } from './Badge.tsx'
import { Field } from './Field.tsx'
import { accountLabel } from './ledger.ts'
import { amount, money } from './money.ts'
import { Block } from './Planned.tsx'
import { ltr, MoreRows } from './purchaseParts.tsx'
import { LoadState } from './states.tsx'
import { useAction } from './useLoad.ts'
import { usePages } from './usePages.ts'
import { iraqTime } from './when.ts'

const tones: Record<WorkRequest['status'], Tone> = { submitted: 'warn', approved: 'good', rejected: 'bad', cancelled: 'neutral' }
const when = iraqTime()
const count = (n: number) => ltr(n.toLocaleString('en-US', { maximumFractionDigits: 3 }))

/** What is asked for in one line: the discount, the correction of the stock, or the total of a voucher. */
export function workDetail(w: WorkRequest): string {
  if (w.percent !== null) return t('web.work.discount', { percent: ltr(`${w.percent}%`), total: w.amount === null ? '—' : money(w.amount, w.currency ?? 'IQD') })
  if (w.from !== null && w.to !== null) return `${t(`web.work.action.${w.action as 'count' | 'expired' | 'damaged'}`)} · ${t('web.work.change', { from: count(w.from), to: count(w.to) })}`
  return w.amount === null ? '' : money(w.amount, w.currency ?? 'IQD')
}

/** Shown after the server answered that this work needs an approval: a reason if there is one, and the button that sends it to the approvals page. */
export function SendForApproval({ admin, request, onSent }: { admin: AdminApi; request: () => Omit<NewWorkRequest, 'id' | 'reason'>; onSent?: () => void }) {
  const [id] = useState(() => crypto.randomUUID())   // one request, however often the button is pressed
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState(false)
  const action = useAction(() => { setSent(true); onSent?.() })
  if (sent) return <p role="status" className="tile text-sm text-green-800">{t('web.work.sent')}</p>
  return (
    <div role="group" aria-label={t('web.work.needed')} className="tile space-y-3 text-sm">
      <p className="font-semibold">{t('web.work.needed')}</p>
      <Field wide><input aria-label={t('web.work.reason')} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <button type="button" className="tool-button bg-brand-700" disabled={action.busy} onClick={() => void action.run(() => admin.askWorkApproval({ ...request(), id, reason: reason.trim() || null }))}>{t('web.work.send')}</button>
    </div>
  )
}

/** The requests of one kind: what this person may decide, and what he asked for himself. */
export function WorkApprovalList({ admin, kind, title, onChanged }: { admin: AdminApi; kind: WorkRequest['kind']; title: string; onChanged: () => void }) {
  const [status, setStatus] = useState('submitted')
  const [version, setVersion] = useState(0)
  const list = usePages(useCallback((before?: number) => { void version; return admin.workApprovals({ status, kind }, before) }, [admin, kind, status, version]))
  const action = useAction(() => { setVersion((v) => v + 1); onChanged() })
  async function decide(w: WorkRequest, to: 'approved' | 'rejected') {
    const values = await ask({
      title: `${t(`web.buy.action.${to}`)} · ${w.title}`, confirm: t(`web.buy.action.${to}`), danger: to === 'rejected', text: workDetail(w),
      fields: to === 'approved' ? [] : [{ label: t('web.buy.why'), required: true, multiline: true, maxLength: 500 }],
    })
    if (values) void action.run(() => admin.decideWorkApproval(w.id, to, values[0] ?? null))
  }
  return (
    <Block title={title} hint={t(`web.work.hint.${kind}`)}>
      <div className="toolbar"><Field><select aria-label={t('web.payments.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">{t('web.payments.all')}</option>{(['submitted', 'approved', 'rejected', 'cancelled'] as const).map((s) => <option key={s} value={s}>{t(`web.buy.status.${s}`)}</option>)}
      </select></Field></div>
      <LoadState load={list.first} empty={t(status === 'submitted' ? 'web.dash.nothingWaits' : 'web.approve.none')} />
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={title}>
          <thead><tr><th>{t('web.work.what')}</th><th>{t('web.payments.status')}</th><th /><th>{t('web.soon.requestedBy')}</th><th>{t('web.work.decided')}</th></tr></thead>
          <tbody>{list.rows.map((w) => (
            <tr key={w.id} className="align-top">
              <td className="min-w-56"><bdi className="font-semibold">{w.title}</bdi><span className="block text-slate-600">{workDetail(w)}</span>{w.reason && <span className="block text-slate-600">{w.reason}</span>}{w.lines.length > 0 && <Lines of={w} />}</td>
              <td><Badge tone={tones[w.status]}>{t(`web.buy.status.${w.status}`)}</Badge></td>
              <td>{w.status === 'submitted' && <span className="flex flex-wrap gap-1">
                {w.mayDecide && (['approved', 'rejected'] as const).map((s) => <button key={s} className={`tool-button ${s === 'approved' ? 'bg-brand-700' : 'danger-button'}`} disabled={action.busy} aria-label={`${t(`web.buy.action.${s}`)}: ${w.title}`} onClick={() => void decide(w, s)}>{t(`web.buy.action.${s}`)}</button>)}
                {w.mine && <button className="tool-button" disabled={action.busy} aria-label={`${t('web.work.takeBack')}: ${w.title}`} onClick={() => void action.run(() => admin.cancelWorkApproval(w.id))}>{t('web.work.takeBack')}</button>}
              </span>}</td>
              <td><bdi dir="ltr">{w.requestedBy ?? '—'}</bdi><span className="block whitespace-nowrap text-slate-600">{when.format(new Date(w.requestedAt))}</span></td>
              <td>{w.decidedAt ? <><bdi dir="ltr">{w.decidedBy ?? '—'}</bdi><span className="block whitespace-nowrap text-slate-600">{when.format(new Date(w.decidedAt))}</span>{w.note && <span className="block text-slate-600">{w.note}</span>}</> : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <MoreRows list={list} />
    </Block>
  )
}

function Lines({ of }: { of: WorkRequest }) {
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-brand-800">{t('web.gl.lineCount', { count: of.lines.length })} · <bdi dir="ltr">{of.date}</bdi></summary>
      <table className="mt-1 w-full text-start text-xs" aria-label={t('web.soon.sectionLines')}>
        <thead><tr><th>{t('web.soon.account')}</th><th>{t('web.soon.debit')}</th><th>{t('web.soon.credit')}</th></tr></thead>
        <tbody>{of.lines.map((l, i) => <tr key={i}><td>{accountLabel({ code: l.code, name: l.name, systemKey: l.systemKey })}{l.note && <span className="block text-slate-600">{l.note}</span>}</td><td>{l.debit > 0 ? `${amount(l.debit)} ${l.currency}` : ''}</td><td>{l.credit > 0 ? `${amount(l.credit)} ${l.currency}` : ''}</td></tr>)}</tbody>
      </table>
    </details>
  )
}
