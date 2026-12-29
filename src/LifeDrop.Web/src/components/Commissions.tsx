import { useCallback, useState, type FormEvent } from 'react'
import { Download } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type UserSummary } from '../api/admin.ts'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { Card } from './PageHead.tsx'
import { LoadState } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const basisText = (basis: 'sales' | 'collected') => t(basis === 'sales' ? 'web.commission.sales' : 'web.commission.collected')

// The commission of the sellers in one month (plan step 5.174). Reported only: nothing is written in the books. Who may not see everybody sees himself; the server decides.
export function Commissions({ admin, me }: { admin: AdminApi; me: Me }) {
  const [month, setMonth] = useState(iraqToday().slice(0, 7))
  const [rates, setRates] = useState(false)
  const seesRates = can(me, ...Permissions.finance, ...Permissions.manageTargets)
  const report = useLoad(useCallback(() => admin.commissions(`${month}-01`), [admin, month]))
  const rows = report.data?.rows
  return (
    <Card title={t('web.commission.title')} note={t('web.commission.note')} actions={(
      <>
        {rows && rows.length > 0 && <button className="tool-button" onClick={() => downloadCsv(`commissions-${month}.csv`, [['seller', 'basis', 'percent', 'currency', 'base', 'commission'], ...rows.map((r) => [r.email, r.basis, r.percent, r.currency, r.base, r.commission])])}><Download className="size-4" aria-hidden="true" />{t('web.reports.download')}</button>}
        {seesRates && <button className="tool-button" onClick={() => setRates(true)}>{t('web.commission.rates')}</button>}
      </>
    )}>
      <div className="flex flex-wrap"><Field><input type="month" aria-label={t('web.commission.month')} value={month} max={iraqToday().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field></div>
      <LoadState load={report} />
      {rows?.length === 0 && <p className="text-slate-600">{t('web.commission.none')}</p>}
      {rows && rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead><tr className="border-b"><th className="py-2">{t('web.soon.seller')}</th><th>{t('web.commission.basis')}</th><th>{t('web.commission.base')}</th><th>{t('web.commission.percent')}</th><th>{t('web.commission.amount')}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={`${r.userId}-${r.currency}`} className="border-b"><td className="py-2">{r.email ?? '—'}</td><td>{basisText(r.basis)}</td><td><bdi dir="ltr">{number(r.base)} {r.currency}</bdi></td><td><bdi dir="ltr">{r.percent}%</bdi></td><td className="font-semibold"><bdi dir="ltr">{number(r.commission)} {r.currency}</bdi></td></tr>)}</tbody>
        </table></div>
      )}
      {rates && <FormModal title={t('web.commission.rates')} wide onClose={() => setRates(false)}><Rates admin={admin} canEdit={can(me, ...Permissions.manageFinance)} onSaved={report.reload} /></FormModal>}
    </Card>
  )
}

function Rates({ admin, canEdit, onSaved }: { admin: AdminApi; canEdit: boolean; onSaved: () => void }) {
  const rates = useLoad(useCallback(() => admin.commissionRates(), [admin]))
  const users = useLoad(useCallback(() => (canEdit ? admin.users().catch(() => [] as UserSummary[]) : Promise.resolve([] as UserSummary[])), [admin, canEdit]))
  const action = useAction(() => { rates.reload(); onSaved() })
  const [user, setUser] = useState('')
  const [basis, setBasis] = useState<'sales' | 'collected'>('sales')
  const [percent, setPercent] = useState('')
  const [from, setFrom] = useState(iraqToday().slice(0, 7))
  function save(e: FormEvent) {
    e.preventDefault()
    void action.run(async () => { await admin.setCommissionRate({ userId: user || null, basis, percent: Number(percent), validFrom: `${from}-01` }); setPercent('') })
  }
  return (
    <div className="space-y-4 text-sm">
      <p className="text-slate-600">{t('web.commission.ratesNote')}</p>
      {canEdit && (
        <form onSubmit={save} className="flex flex-wrap items-end gap-3">
          <Field><select aria-label={t('web.soon.seller')} value={user} onChange={(e) => setUser(e.target.value)}><option value="">{t('web.commission.everybody')}</option>{(users.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.email ?? u.id}</option>)}</select></Field>
          <Field><select aria-label={t('web.commission.basis')} value={basis} onChange={(e) => setBasis(e.target.value as 'sales' | 'collected')}><option value="sales">{basisText('sales')}</option><option value="collected">{basisText('collected')}</option></select></Field>
          <Field><input aria-label={t('web.commission.percent')} required type="number" min={0} max={100} step="0.01" className="w-28" value={percent} onChange={(e) => setPercent(e.target.value)} /></Field>
          <Field><input aria-label={t('web.commission.from')} required type="month" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <button type="submit" className="tool-button bg-brand-700" disabled={action.busy || percent.trim() === '' || !from}>{t('web.places.save')}</button>
        </form>
      )}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <LoadState load={rates} empty={t('web.commission.noRates')} />
      {(rates.data?.length ?? 0) > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead><tr className="border-b"><th className="py-2">{t('web.soon.seller')}</th><th>{t('web.commission.basis')}</th><th>{t('web.commission.percent')}</th><th>{t('web.commission.from')}</th><th>{t('web.commission.setBy')}</th></tr></thead>
          <tbody>{rates.data!.map((r) => <tr key={r.id} className="border-b"><td className="py-2">{r.userId ? r.email ?? '—' : t('web.commission.everybody')}</td><td>{basisText(r.basis)}</td><td><bdi dir="ltr">{r.percent}%</bdi></td><td><bdi>{r.validFrom.slice(0, 7)}</bdi></td><td>{r.setBy ?? '—'}</td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  )
}
