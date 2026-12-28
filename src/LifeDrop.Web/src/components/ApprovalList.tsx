import { useCallback, useState } from 'react'
import { CircleCheck, CircleX, Clock } from 'lucide-react'
import { can, Permissions, type AdminApi, type Approval, type ApprovalKind, type Me } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge, type Tone } from './Badge.tsx'
import { Field } from './Field.tsx'
import { money } from './money.ts'
import { Block } from './Planned.tsx'
import { ltr, MoreRows } from './purchaseParts.tsx'
import { LoadState } from './states.tsx'
import { useAction } from './useLoad.ts'
import { usePages } from './usePages.ts'
import { iraqTime } from './when.ts'

const tones: Record<Approval['status'], Tone> = { submitted: 'warn', approved: 'good', rejected: 'bad', cancelled: 'neutral' }
const when = iraqTime()

/** The requests of one kind with every step of them: what waits first, and on demand what was decided (plan step 5.163). */
export function ApprovalList({ admin, me, kind, title, onChanged, onReview }: { admin: AdminApi; me: Me; kind: ApprovalKind; title: string; onChanged: () => void; onReview?: () => void }) {
  const approve = can(me, ...Permissions.approveFinance)
  const [status, setStatus] = useState('submitted')
  const [version, setVersion] = useState(0)
  const list = usePages(useCallback((before?: number) => { void version; return admin.approvals({ status, kind }, before) }, [admin, kind, status, version]))
  const action = useAction(() => { setVersion((v) => v + 1); onChanged() })
  async function decide(a: Approval, to: 'approved' | 'rejected') {
    const values = await ask({
      title: t(`web.buy.paymentAction.${to}`, { number: ltr(a.number) }), confirm: t(`web.buy.action.${to}`), danger: to === 'rejected', text: `${a.supplierName} · ${money(a.amount, a.currency)}`,
      fields: to === 'approved' ? [] : [{ label: t('web.buy.why'), required: true, multiline: true, maxLength: 500 }],
    })
    if (values) void action.run(() => admin.decideApproval(a.id, to, values[0] ?? null))
  }
  return (
    <Block title={title} end={onReview && <button className="tool-button" onClick={onReview}>{t('web.tab.purchasing')}</button>}>
      <div className="toolbar"><Field><select aria-label={t('web.payments.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">{t('web.payments.all')}</option>{(['submitted', 'approved', 'rejected', 'cancelled'] as const).map((s) => <option key={s} value={s}>{t(`web.buy.status.${s}`)}</option>)}
      </select></Field></div>
      <LoadState load={list.first} empty={t(status === 'submitted' ? 'web.dash.nothingWaits' : 'web.approve.none')} />
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={title}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.payments.amount')}</th><th>{t('web.payments.status')}</th>{approve && <th />}<th>{t('web.approve.steps')}</th><th>{t('web.soon.requestedBy')}</th></tr></thead>
          <tbody>{list.rows.map((a) => (
            <tr key={a.id}>
              <td><bdi dir="ltr" className="font-semibold whitespace-nowrap">{a.number}</bdi><span className="block font-normal text-slate-600"><bdi>{a.supplierName}</bdi></span></td>
              <td className="whitespace-nowrap">{money(a.amount, a.currency)}{a.currency !== 'IQD' && a.baseAmount !== null && <span className="block text-slate-600">{money(a.baseAmount, 'IQD')}</span>}</td>
              <td><Badge tone={tones[a.status]}>{t(`web.buy.status.${a.status}`)}</Badge></td>
              {approve && <td>{a.status === 'submitted' && <span className="flex flex-wrap gap-1">
                {(a.approvedByMe ? ['rejected' as const] : ['approved' as const, 'rejected' as const]).map((s) => <button key={s} className={`tool-button ${s === 'approved' ? 'bg-brand-700' : 'danger-button'}`} disabled={action.busy} aria-label={t(`web.buy.paymentAction.${s}`, { number: a.number })} onClick={() => void decide(a, s)}>{t(`web.buy.action.${s}`)}</button>)}
              </span>}</td>}
              <td className="min-w-56"><Steps of={a} /></td>
              <td><bdi dir="ltr">{a.requestedBy ?? '—'}</bdi><span className="block whitespace-nowrap text-slate-600">{when.format(new Date(a.requestedAt))}</span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <MoreRows list={list} />
    </Block>
  )
}

/** Who approved on which level, and which level is still waited for. */
function Steps({ of }: { of: Approval }) {
  const waits = of.status === 'submitted' ? of.levels - of.decisions.length : 0
  return (
    <ol className="space-y-1">
      {of.decisions.map((d) => (
        <li key={d.level} className="flex items-start gap-2">
          {d.decision === 'approved' ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-green-800" aria-hidden="true" /> : <CircleX className="mt-0.5 size-4 shrink-0 text-red-700" aria-hidden="true" />}
          <span>{of.levels > 1 && `${t('web.approve.level', { level: d.level })} · `}{t(`web.buy.status.${d.decision}`)} · <bdi dir="ltr">{d.by ?? '—'}</bdi> · {when.format(new Date(d.at))}{d.note && <span className="block text-slate-600">{d.note}</span>}</span>
        </li>
      ))}
      {Array.from({ length: Math.max(0, waits) }, (_, i) => (
        <li key={`w${i}`} className="flex items-start gap-2 text-slate-600"><Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{of.approvedByMe ? t('web.approve.waitsOther') : `${of.levels > 1 ? `${t('web.approve.level', { level: of.decisions.length + i + 1 })} · ` : ''}${t('web.buy.status.submitted')}`}</li>
      ))}
    </ol>
  )
}
