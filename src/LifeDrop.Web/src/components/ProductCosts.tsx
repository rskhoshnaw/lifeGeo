import { useCallback, useState, type ChangeEvent } from 'react'
import { can, Permissions, type AdminApi, type CostRow, type Me, type ProductCost } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Badge, type Tone } from './Badge.tsx'
import { costsFromText } from './costCsv.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { amount, money } from './money.ts'
import { AddButton } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { LoadState } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { iraqTime } from './when.ts'

const states: Record<CostRow['state'], Tone> = { new: 'good', changed: 'info', same: 'neutral', unknown: 'bad', repeated: 'bad' }
const cost = (value: number | null) => (value === null ? t('web.buy.notKnown') : money(value, 'IQD'))

/** What one piece of every product cost us, and costs for the goods that were here before the first purchase (plan step 5.154). */
export function ProductCosts({ admin, me }: { admin: AdminApi; me: Me }) {
  const [missing, setMissing] = useState(false)
  const [q, setQ] = useState('')
  const [typing, setTyping] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [history, setHistory] = useState<ProductCost | null>(null)
  const list = useLoad(useCallback(() => admin.productCosts(), [admin]))
  const without = (list.data ?? []).filter((p) => p.quantity > 0 && p.average === null)
  const rows = (missing ? without : list.data ?? []).filter((p) => `${p.code} ${p.name}`.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <Block title={t('web.buy.tabCosts')} hint={t('web.buy.costsHint')} end={can(me, ...Permissions.manageFinance) && <AddButton label={t('web.buy.setCosts')} onClick={() => { setMessage(null); setTyping(true) }} />}>
      {message && <p role="status" className="text-sm text-green-800">{message}</p>}
      <LoadState load={list} empty={t('web.catalog.noResults')} />
      {without.length > 0 && <p role="note" className="text-sm text-amber-800">{t('web.buy.withoutCost', { count: without.length })}</p>}
      {list.data && list.data.length > 0 && <div className="toolbar">
        <Field><input type="search" aria-label={t('web.catalog.search')} value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} />{t('web.buy.onlyMissing')}</label>
      </div>}
      {rows.length > 0 ? (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.buy.tabCosts')}>
          <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.buy.averageCost')}</th><th>{t('web.buy.lastPurchase')}</th><th>{t('web.catalog.stock')}</th><th>{t('web.returns.value')}</th><th /></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.productId}>
              <td>{p.name}<span className="block text-slate-600"><bdi dir="ltr">{p.code}</bdi></span></td><td className={`whitespace-nowrap ${p.average === null && p.quantity > 0 ? 'text-amber-800' : 'font-semibold'}`}>{cost(p.average)}</td>
              <td className="whitespace-nowrap">{p.lastPurchase === null ? '—' : <>{money(p.lastPurchase, 'IQD')}<span className="block text-slate-600"><bdi dir="ltr">{p.lastPurchaseDate}</bdi></span></>}</td>
              <td className="whitespace-nowrap">{amount(p.quantity)} {p.unit}</td><td className="whitespace-nowrap">{p.value === null ? '—' : money(p.value, 'IQD')}</td>
              <td><button className="tool-button" aria-label={t('web.buy.costHistoryOf', { name: p.name })} onClick={() => setHistory(p)}>{t('web.buy.costHistory')}</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : list.data && list.data.length > 0 && <p className="text-sm text-slate-600">{t('web.buy.noneFound')}</p>}
      {typing && <FormModal title={t('web.buy.setCosts')} wide onClose={() => setTyping(false)}><CostForm admin={admin} start={without} onDone={() => { setTyping(false); setMessage(t('web.buy.costSaved')); list.reload() }} /></FormModal>}
      {history && <FormModal title={t('web.buy.costHistoryOf', { name: history.name })} wide onClose={() => setHistory(null)}><CostHistory admin={admin} id={history.productId} /></FormModal>}
    </Block>
  )
}

function CostForm({ admin, start, onDone }: { admin: AdminApi; start: ProductCost[]; onDone: () => void }) {
  const [text, setText] = useState(() => start.map((p) => `${p.code}, `).join('\n'))
  const [currency, setCurrency] = useState('IQD')
  const [note, setNote] = useState('')
  const [checked, setChecked] = useState<CostRow[] | null>(null)
  const action = useAction()
  const typed = text.split('\n').filter((l) => !/^[^,،]+[,،]\s*$/.test(l)).join('\n')   // a code without a cost is simply not typed yet
  const { rows, bad } = costsFromText(typed)
  const send = (dryRun: boolean) => admin.setProductCosts({ dryRun, currency, note: note.trim() || null, rows })
  const file = async (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setText(await f.text()); setChecked(null) } }
  const clean = checked?.every((r) => r.state !== 'unknown' && r.state !== 'repeated') && checked.some((r) => r.state !== 'same')
  return (
    <div className="space-y-4 text-sm">
      <p className="text-slate-600">{t('web.buy.setCostsHint')}</p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field><select aria-label={t('web.daily.currency')} value={currency} onChange={(e) => { setCurrency(e.target.value); setChecked(null) }}><option>IQD</option><option>USD</option></select></Field>
        <Field><input aria-label={t('web.payments.note')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <Field><input type="file" accept=".csv,text/csv,text/plain" aria-label={t('web.buy.costFile')} onChange={(e) => void file(e)} /></Field>
      </div>
      <Field wide><textarea dir="ltr" rows={8} className="font-mono" aria-label={t('web.buy.costList')} value={text} onChange={(e) => { setText(e.target.value); setChecked(null) }} /></Field>
      {bad.length > 0 && <p role="alert" className="text-red-700">{t('web.buy.costBad', { line: bad[0]! })}</p>}
      {checked && (
        <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.buy.costCheck')}>
          <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.payments.status')}</th><th>{t('web.buy.averageCost')}</th><th>{t('web.catalog.stock')}</th><th>{t('web.buy.valueChange')}</th></tr></thead>
          <tbody>{checked.map((r) => (
            <tr key={r.line}><td>{r.name ?? '—'}<span className="block text-slate-600"><bdi dir="ltr">{r.code}</bdi></span></td><td><Badge tone={states[r.state]}>{t(`web.buy.costState.${r.state}`)}</Badge></td>
              <td className="whitespace-nowrap">{r.newAverage === null ? '—' : <>{money(r.newAverage, 'IQD')}{r.oldAverage !== null && r.oldAverage !== r.newAverage && <span className="block text-slate-600">{money(r.oldAverage, 'IQD')}</span>}</>}</td>
              <td>{r.quantity === null ? '—' : amount(r.quantity)}</td><td className="whitespace-nowrap">{money(r.valueChange, 'IQD')}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="tool-button" disabled={action.busy || rows.length === 0 || bad.length > 0} onClick={() => void action.run(() => send(true)).then((r) => r && setChecked(r))}>{t('web.buy.costCheck')}</button>
        <button className="tool-button bg-brand-700" disabled={action.busy || !clean} onClick={() => void action.run(() => send(false)).then((r) => r && onDone())}>{t('web.buy.costSave')}</button>
      </div>
    </div>
  )
}

function CostHistory({ admin, id }: { admin: AdminApi; id: string }) {
  const list = useLoad(useCallback(() => admin.productCostEvents(id), [admin, id]))
  return (
    <>
      <LoadState load={list} empty={t('web.buy.noCostHistory')} />
      {list.data && list.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.buy.costHistory')}>
          <thead><tr><th>{t('web.payments.date')}</th><th>{t('web.gl.kind')}</th><th>{t('web.buy.averageCost')}</th><th>{t('web.buy.valueChange')}</th><th>{t('web.payments.note')}</th></tr></thead>
          <tbody>{list.data.map((e) => (
            <tr key={e.seq}><td className="whitespace-nowrap">{iraqTime().format(new Date(e.at))}</td><td>{t(`web.buy.costKind.${e.kind}`)}</td><td className="whitespace-nowrap">{cost(e.newAverage)}{e.oldAverage !== null && <span className="block text-slate-600">{money(e.oldAverage, 'IQD')}</span>}</td>
              <td className="whitespace-nowrap">{money(e.valueChange, 'IQD')}</td><td>{[e.note, e.actor].filter(Boolean).join(' · ') || '—'}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  )
}
