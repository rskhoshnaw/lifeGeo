import { useCallback, useState, type FormEvent } from 'react'
import { can, Permissions, type AdminApi, type Me, type Supplier } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { money } from './money.ts'
import { AddButton } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { LoadState } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

/** Suppliers with their terms and what we owe each one (plan step 5.151). The money is there only for whoever may see purchase prices. */
export function Suppliers({ admin, me, startNew = false, onChanged }: { admin: AdminApi; me: Me; startNew?: boolean; onChanged: () => void }) {
  const manage = can(me, ...Permissions.managePurchasing)
  const prices = can(me, ...Permissions.purchasePrices)
  const list = useLoad(useCallback(() => admin.suppliers(), [admin]))
  const [editing, setEditing] = useState<Supplier | 'new' | null>(startNew && manage ? 'new' : null)
  const [statement, setStatement] = useState<Supplier | null>(null)
  const [q, setQ] = useState('')
  const rows = (list.data ?? []).filter((s) => [s.name, s.phone, s.city].some((x) => x?.toLowerCase().includes(q.trim().toLowerCase())))
  return (
    <Block title={t('web.soon.tabSuppliers')} hint={t('web.soon.suppliersHint')} end={manage && <AddButton label={t('web.soon.newSupplier')} onClick={() => setEditing('new')} />}>
      <LoadState load={list} empty={t('web.buy.noSuppliers')} />
      {list.data && list.data.length > 0 && <>
        <div className="toolbar"><Field><input type="search" aria-label={t('web.action.search')} value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
        {rows.length === 0 && <p className="text-sm text-slate-600">{t('web.buy.noneFound')}</p>}
      </>}
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.tabSuppliers')}>
          <thead><tr><th>{t('web.soon.supplier')}</th>{prices && <th>{t('web.soon.owedToSupplier')}</th>}{(manage || prices) && <th />}<th>{t('web.wholesaler.phone')}</th><th>{t('web.stock.city')}</th><th>{t('web.soon.paymentTerms')}</th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id}>
              <td className="font-semibold">{s.name}{!s.isActive && <> <Badge>{t('web.gl.inactive')}</Badge></>}</td>
              {prices && <td className="whitespace-nowrap">{[[s.balanceIqd, 'IQD'], [s.balanceUsd, 'USD']].filter(([v]) => v).map(([v, c]) => <span key={c} className={`block ${Number(v) < 0 ? 'text-green-800' : ''}`}>{money(Number(v), String(c))}</span>)}{!s.balanceIqd && !s.balanceUsd && '0'}</td>}
              {(manage || prices) && <td><span className="flex flex-wrap gap-1">
                {prices && <button className="tool-button" aria-label={t('web.buy.statementOf', { name: s.name })} onClick={() => setStatement(s)}>{t('web.buy.statement')}</button>}
                {manage && <button className="tool-button" aria-label={t('web.buy.editSupplier', { name: s.name })} onClick={() => setEditing(s)}>{t('web.gl.edit')}</button>}
              </span></td>}
              <td>{s.phone ? <bdi dir="ltr" className="whitespace-nowrap">{s.phone}</bdi> : '—'}</td><td>{s.city ?? '—'}</td>
              <td>{s.paymentDays === null ? '—' : s.paymentDays === 0 ? t('web.buy.paidNow') : t('web.buy.days', { count: s.paymentDays })} · {s.currency}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {editing && (
        <FormModal title={editing === 'new' ? t('web.soon.newSupplier') : t('web.buy.editSupplier', { name: editing.name })} wide onClose={() => setEditing(null)}>
          <SupplierForm admin={admin} supplier={editing === 'new' ? null : editing} onDone={() => { setEditing(null); list.reload(); onChanged() }} />
        </FormModal>
      )}
      {statement && <FormModal title={t('web.buy.statementOf', { name: statement.name })} wide onClose={() => setStatement(null)}><Statement admin={admin} id={statement.id} /></FormModal>}
    </Block>
  )
}

function SupplierForm({ admin, supplier, onDone }: { admin: AdminApi; supplier: Supplier | null; onDone: () => void }) {
  const [id] = useState(() => supplier?.id ?? crypto.randomUUID())
  const [value, setValue] = useState({
    name: supplier?.name ?? '', phone: supplier?.phone ?? '', city: supplier?.city ?? '', address: supplier?.address ?? '', taxNumber: supplier?.taxNumber ?? '', paymentDays: supplier?.paymentDays?.toString() ?? '', currency: supplier?.currency ?? 'IQD',
    note: supplier?.note ?? '', isActive: supplier?.isActive ?? true,
  })
  const action = useAction()
  const text = (name: 'phone' | 'city' | 'address' | 'taxNumber' | 'note') => value[name].trim() || null
  async function submit(event: FormEvent) {
    event.preventDefault()
    const input = { id, name: value.name.trim(), phone: text('phone'), city: text('city'), address: text('address'), taxNumber: text('taxNumber'), note: text('note'), paymentDays: value.paymentDays === '' ? null : Number(value.paymentDays), currency: value.currency, isActive: value.isActive }
    if (await action.run(async () => (await admin.saveSupplier(input, !supplier), true))) onDone()
  }
  const input = (name: 'phone' | 'city' | 'address' | 'taxNumber', label: string, max: number, ltr = false) =>
    <Field><input aria-label={label} dir={ltr ? 'ltr' : undefined} maxLength={max} value={value[name]} onChange={(e) => setValue({ ...value, [name]: e.target.value })} /></Field>
  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <Field><input aria-label={t('web.soon.supplierName')} required maxLength={160} value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} /></Field>
      {input('phone', t('web.wholesaler.phone'), 40, true)}{input('city', t('web.stock.city'), 100)}{input('address', t('web.wholesaler.address'), 300)}
      <Field><input type="number" min={0} max={365} step={1} dir="ltr" aria-label={t('web.buy.paymentDays')} value={value.paymentDays} onChange={(e) => setValue({ ...value, paymentDays: e.target.value })} /></Field>
      <Field><select aria-label={t('web.daily.currency')} value={value.currency} onChange={(e) => setValue({ ...value, currency: e.target.value })}><option>IQD</option><option>USD</option></select></Field>
      {input('taxNumber', t('web.soon.taxNumber'), 60, true)}
      <Field wide><textarea aria-label={t('web.payments.note')} rows={2} maxLength={500} value={value.note} onChange={(e) => setValue({ ...value, note: e.target.value })} /></Field>
      <div className="space-y-3 sm:col-span-2">
        {supplier && <label className="flex items-center gap-2"><input type="checkbox" checked={value.isActive} onChange={(e) => setValue({ ...value, isActive: e.target.checked })} />{t('web.buy.reactivate')}</label>}
        {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
        <button className="tool-button bg-brand-700" disabled={action.busy || !value.name.trim()}>{t('web.places.save')}</button>
      </div>
    </form>
  )
}

function Statement({ admin, id }: { admin: AdminApi; id: string }) {
  const list = useLoad(useCallback(() => admin.supplierStatement(id), [admin, id]))
  return (
    <>
      <LoadState load={list} empty={t('web.buy.noStatement')} />
      {list.data && list.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.buy.statement')}>
          <thead><tr><th>{t('web.payments.date')}</th><th>{t('web.gl.kind')}</th><th>{t('web.payments.amount')}</th><th>{t('web.statement.balance')}</th><th>{t('web.payments.note')}</th></tr></thead>
          <tbody>{list.data.map((l) => (
            <tr key={l.seq}><td><bdi dir="ltr" className="whitespace-nowrap">{l.date}</bdi></td><td>{t(`web.buy.ledger.${l.kind}`)}</td><td className="whitespace-nowrap">{money(l.amount, l.currency)}</td><td className="whitespace-nowrap font-semibold">{money(l.running, l.currency)}</td><td>{l.note ?? '—'}</td></tr>
          ))}</tbody>
        </table></div>
      )}
    </>
  )
}
