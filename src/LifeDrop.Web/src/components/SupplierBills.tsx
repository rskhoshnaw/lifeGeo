import { useCallback, useState, type FormEvent } from 'react'
import { ArrowRight, Plus, X } from 'lucide-react'
import { can, costKinds, iraqToday, Permissions, type AdminApi, type BillableItem, type CostKind, type GoodsReceipt, type Me, type Supplier, type SupplierBill } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { amount, money } from './money.ts'
import { AddButton, Card, Facts, PageHead } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { askReverse, BackBadge, DocNumber, ltr, MoreRows } from './purchaseParts.tsx'
import { parseMoney } from '../pages/moneyInput.ts'
import { lineAmount, parsePrice, parseQuantity } from './quantity.ts'
import { LoadFailed, LoadState, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { usePages } from './usePages.ts'

/** What suppliers asked for, compared with the order and with what came (plan step 5.155). */
export function SupplierBills({ admin, me, onNew, onChanged }: { admin: AdminApi; me: Me; onNew: () => void; onChanged: () => void }) {
  const write = can(me, ...Permissions.supplierBills)
  const [open, setOpen] = useState<string | null>(null)
  const [unpaid, setUnpaid] = useState(false)
  const list = usePages(useCallback((before?: number) => admin.supplierBills({ open: unpaid }, before), [admin, unpaid]))
  const today = iraqToday()
  return (
    <Block title={t('web.soon.bills')} hint={t('web.soon.billsHint')} end={write && <AddButton label={t('web.soon.newBill')} onClick={onNew} />}>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unpaid} onChange={(e) => setUnpaid(e.target.checked)} />{t('web.buy.onlyOpen')}</label>
      <LoadState load={list.first} empty={t(unpaid ? 'web.buy.noDebt' : 'web.buy.noBills')} />
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.bills')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.payments.amount')}</th><th>{t('web.buy.remaining')}</th><th>{t('web.soon.supplier')}</th><th>{t('web.buy.supplierBillNumber')}</th><th>{t('web.soon.dueDate')}</th></tr></thead>
          <tbody>{list.rows.map((b) => (
            <tr key={b.id}>
              <td><DocNumber number={b.number} date={b.date} onOpen={() => setOpen(b.id)} /></td><td className="whitespace-nowrap">{money(b.total, b.currency)}</td>
              <td className="whitespace-nowrap">{b.reversesId || b.reversedById ? <BackBadge of={b} /> : money(b.remaining ?? 0, b.currency)}</td><td>{b.supplierName}</td><td><bdi dir="ltr">{b.supplierNumber}</bdi></td>
              <td><bdi dir="ltr" className={`whitespace-nowrap ${b.remaining && b.dueDate < today ? 'text-red-700' : ''}`}>{b.dueDate}</bdi></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <MoreRows list={list} />
      {open && <BillWindow admin={admin} id={open} write={write} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); list.first.reload(); onChanged() }} />}
    </Block>
  )
}

export function BillWindow({ admin, id, write, onClose, onChanged }: { admin: AdminApi; id: string; write: boolean; onClose: () => void; onChanged: () => void }) {
  const load = useLoad(useCallback(() => admin.supplierBill(id), [admin, id]))
  const action = useAction()
  const bill = load.data?.bill
  const reverse = async (of: SupplierBill) => {
    const back = await askReverse(of)
    if (back && await action.run(async () => (await admin.reversePurchasing('supplier-bills', of.id, back), true))) onChanged()
  }
  return (
    <FormModal title={bill ? `${t('web.soon.bill')} ${ltr(bill.number)}` : t('web.soon.bill')} wide onClose={onClose}>
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {!load.data && !load.error && <Skeleton />}
      {load.data && bill && (
        <div className="space-y-5 text-sm">
          <Facts items={[
            [t('web.soon.supplier'), bill.supplierName], [t('web.buy.supplierBillNumber'), <bdi key="n" dir="ltr">{bill.supplierNumber}</bdi>], [t('web.payments.amount'), money(bill.total, bill.currency)],
            [t('web.soon.billDate'), <bdi key="d" dir="ltr">{bill.date}</bdi>], [t('web.soon.dueDate'), <bdi key="u" dir="ltr">{bill.dueDate}</bdi>],
            [t('web.buy.remaining'), bill.reversesId || bill.reversedById ? <BackBadge key="r" of={bill} /> : money(bill.remaining ?? 0, bill.currency)],
            [t('web.acc.by'), bill.createdBy && <bdi key="b" dir="ltr">{bill.createdBy}</bdi>], [t('web.payments.note'), bill.note],
          ]} />
          {load.data.items.length > 0 && <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.soon.sectionGoods')}>
            <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.buy.quantity')}</th><th>{t('web.buy.billPrice')}</th><th>{t('web.buy.lineTotal')}</th><th>{t('web.buy.returnFrom')}</th></tr></thead>
            <tbody>{load.data.items.map((i, n) => (
              <tr key={n}><td>{i.productName}<span className="block text-slate-600"><bdi dir="ltr">{i.productCode}</bdi></span></td><td className="whitespace-nowrap">{amount(i.quantity)} {i.unit}</td>
                <td className="whitespace-nowrap">{money(i.unitPrice, bill.currency)}{(i.orderCurrency !== bill.currency || i.orderPrice !== i.unitPrice) && <span className="block text-amber-800">{t('web.buy.priceDiffers', { price: money(i.orderPrice, i.orderCurrency) })}</span>}</td>
                <td className="whitespace-nowrap">{money(i.amount, bill.currency)}</td><td><bdi dir="ltr" className="whitespace-nowrap">{i.receiptNumber}</bdi></td></tr>
            ))}</tbody>
          </table></div>}
          {load.data.costs.length > 0 && <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.buy.otherCosts')}>
            <thead><tr><th>{t('web.buy.otherCosts')}</th><th>{t('web.payments.amount')}</th><th>{t('web.buy.returnFrom')}</th><th>{t('web.payments.note')}</th></tr></thead>
            <tbody>{load.data.costs.map((c, n) => <tr key={n}><td>{t(`web.buy.cost.${c.kind}`)}</td><td className="whitespace-nowrap">{money(c.amount, bill.currency)}</td><td><bdi dir="ltr" className="whitespace-nowrap">{c.receiptNumber}</bdi></td><td>{c.note ?? '—'}</td></tr>)}</tbody>
          </table></div>}
          {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
          {write && !bill.reversesId && !bill.reversedById && <button className="tool-button danger-button" disabled={action.busy} onClick={() => void reverse(bill)}>{t('web.gl.reverse')}</button>}
        </div>
      )}
    </FormModal>
  )
}

export function SupplierBillForm({ admin, onDone, onBack }: { admin: AdminApi; onDone: (message: string) => void; onBack: () => void }) {
  const [supplierId, setSupplierId] = useState('')
  const suppliers = useLoad(useCallback(() => admin.suppliers(), [admin]))
  const load = useLoad(useCallback(async () => {
    if (!supplierId) return null
    const [items, receipts] = await Promise.all([admin.billableGoods(supplierId), admin.goodsReceipts({ supplierId })])
    return { of: supplierId, items, receipts: receipts.filter((r) => !r.reversesId && !r.reversedById) }
  }, [admin, supplierId]))
  const supplier = suppliers.data?.find((s) => s.id === supplierId)
  const goods = load.data?.of === supplierId ? load.data : null
  return (
    <section className="space-y-6">
      <PageHead title={t('web.soon.newBill')} note={t('web.buy.billNote')}><button className="tool-button" onClick={onBack}><ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />{t('web.ask.back')}</button></PageHead>
      <LoadState load={suppliers} empty={t('web.buy.noSuppliers')} />
      {suppliers.data && suppliers.data.length > 0 && <Card title={t('web.soon.supplier')}><div className="grid gap-4 text-sm sm:grid-cols-2">
        <Field><select aria-label={t('web.soon.supplier')} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}><option value="">—</option>{suppliers.data.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      </div></Card>}
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {supplier && goods && <BillFields key={supplierId} admin={admin} supplier={supplier} items={goods.items} receipts={goods.receipts} onDone={onDone} />}
    </section>
  )
}

interface CostLine { key: string; kind: CostKind; receiptId: string; amount: string; note: string }

function BillFields({ admin, supplier, items, receipts, onDone }: { admin: AdminApi; supplier: Supplier; items: BillableItem[]; receipts: GoodsReceipt[]; onDone: (message: string) => void }) {
  const today = iraqToday()
  const [id] = useState(() => crypto.randomUUID())
  const [head, setHead] = useState({ supplierNumber: '', date: today, dueDate: '', currency: items[0]?.currency ?? supplier.currency, note: '' })
  const [chosen, setChosen] = useState<Record<string, { quantity: string; price: string }>>({})
  const [costs, setCosts] = useState<CostLine[]>([])
  const action = useAction()
  const lines = items.filter((i) => chosen[i.receiptItemId]).map((i) => ({ item: i, q: parseQuantity(chosen[i.receiptItemId]!.quantity), p: chosen[i.receiptItemId]!.price.trim() ? parsePrice(chosen[i.receiptItemId]!.price, head.currency) : null }))
  const extra = costs.map((c) => ({ ...c, value: parseMoney(c.amount, head.currency).value }))
  const total = lines.reduce((sum, l) => sum + lineAmount(l.q ?? 0, l.p ?? 0), 0) + extra.reduce((sum, c) => sum + (c.value ?? 0), 0)
  const good = lines.length + extra.length > 0 && lines.every((l) => l.q && l.q <= l.item.billable && l.p !== null) && extra.every((c) => c.value && c.receiptId)
  const tick = (i: BillableItem, on: boolean) => setChosen((old) => { const next = { ...old }; if (on) next[i.receiptItemId] = { quantity: String(i.billable), price: i.currency === head.currency ? String(i.orderPrice) : '' }; else delete next[i.receiptItemId]; return next })
  const named = (field: TextKey, i: BillableItem) => `${t(field)} · ${i.productName} · ${i.receiptNumber}`
  const setCost = (key: string, change: Partial<CostLine>) => setCosts(costs.map((c) => (c.key === key ? { ...c, ...change } : c)))
  async function submit(event: FormEvent) {
    event.preventDefault()
    const saved = await action.run(async () => {
      await admin.createSupplierBill({
        id, supplierId: supplier.id, supplierNumber: head.supplierNumber.trim(), date: head.date, dueDate: head.dueDate || null, currency: head.currency, note: head.note.trim() || null,
        items: lines.map((l) => ({ receiptItemId: l.item.receiptItemId, quantity: l.q!, unitPrice: l.p! })), costs: extra.map((c) => ({ kind: c.kind, receiptId: c.receiptId, amount: c.value!, note: c.note.trim() || null })),
      })
      return true
    })
    if (saved) onDone(t('web.buy.billSaved'))
  }
  return (
    <form className="space-y-5 text-sm" onSubmit={(e) => void submit(e)}>
      <Card title={t('web.soon.bill')}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field><input required dir="ltr" maxLength={80} aria-label={t('web.buy.supplierBillNumber')} value={head.supplierNumber} onChange={(e) => setHead({ ...head, supplierNumber: e.target.value })} /></Field>
          <Field><input type="date" required max={today} aria-label={t('web.soon.billDate')} value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
          <div><Field><input type="date" min={head.date} aria-label={t('web.soon.dueDate')} value={head.dueDate} onChange={(e) => setHead({ ...head, dueDate: e.target.value })} /></Field><p className="mt-1 text-xs text-slate-600">{t('web.buy.dueByTerms')}</p></div>
          <Field><select aria-label={t('web.daily.currency')} value={head.currency} onChange={(e) => setHead({ ...head, currency: e.target.value })}><option>IQD</option><option>USD</option></select></Field>
          <Field><input aria-label={t('web.payments.note')} maxLength={500} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} /></Field>
        </div>
      </Card>
      <Card title={t('web.buy.notBilled')}>
        {items.length === 0 && <p className="text-slate-600">{t('web.buy.nothingToBill')}</p>}
        {items.length > 0 && <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.buy.notBilled')}>
          <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.buy.quantity')}</th><th>{t('web.buy.billPrice')}</th><th>{t('web.buy.lineTotal')}</th><th>{t('web.buy.orderPrice')}</th><th>{t('web.buy.returnFrom')}</th></tr></thead>
          <tbody>{items.map((i) => {
            const typed = chosen[i.receiptItemId]
            const line = lines.find((l) => l.item === i)
            return (
              <tr key={i.receiptItemId}>
                <td><label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={!!typed} onChange={(e) => tick(i, e.target.checked)} /><span>{i.productName}<span className="block text-slate-600"><bdi dir="ltr">{[i.productCode, i.batch].filter(Boolean).join(' · ')}</bdi></span></span></label></td>
                <td>{typed ? <input type="number" dir="ltr" className="w-24" min={0} max={i.billable} step="any" aria-label={named('web.buy.quantity', i)} value={typed.quantity} onChange={(e) => setChosen({ ...chosen, [i.receiptItemId]: { ...typed, quantity: e.target.value } })} /> : `${amount(i.billable)} ${i.unit}`}</td>
                <td>{typed ? <input inputMode="decimal" dir="ltr" className="w-28" aria-label={named('web.buy.billPrice', i)} aria-invalid={line?.p === null} value={typed.price} onChange={(e) => setChosen({ ...chosen, [i.receiptItemId]: { ...typed, price: e.target.value } })} /> : '—'}</td>
                <td className="whitespace-nowrap">{line?.q && line.p !== null ? money(lineAmount(line.q, line.p), head.currency) : '—'}</td>
                <td className={`whitespace-nowrap ${line && line.p !== null && (i.currency !== head.currency || line.p !== i.orderPrice) ? 'font-semibold text-amber-800' : ''}`}>{money(i.orderPrice, i.currency)}</td>
                <td><DocNumber number={i.receiptNumber} date={i.receiptDate} /></td>
              </tr>
            )
          })}</tbody>
        </table></div>}
      </Card>
      <Card title={t('web.buy.otherCosts')} note={t('web.buy.otherCostsHint')} actions={receipts.length > 0 &&
        <button type="button" className="tool-button" onClick={() => setCosts([...costs, { key: crypto.randomUUID(), kind: 'freight', receiptId: receipts[0]!.id, amount: '', note: '' }])}><Plus className="size-4" aria-hidden="true" />{t('web.buy.addCost')}</button>}>
        {costs.length > 0 && <div className="space-y-3">{extra.map((c, i) => (
          <div key={c.key} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <Field><select aria-label={t('web.buy.lineOf', { field: t('web.gl.kind'), number: i + 1 })} value={c.kind} onChange={(e) => setCost(c.key, { kind: e.target.value as CostKind })}>{costKinds.map((k) => <option key={k} value={k}>{t(`web.buy.cost.${k}`)}</option>)}</select></Field>
            <Field><select aria-label={t('web.buy.lineOf', { field: t('web.buy.returnFrom'), number: i + 1 })} value={c.receiptId} onChange={(e) => setCost(c.key, { receiptId: e.target.value })}>{receipts.map((r) => <option key={r.id} value={r.id}>{r.number} · {r.date}</option>)}</select></Field>
            <Field><input inputMode="decimal" dir="ltr" required aria-label={t('web.buy.lineOf', { field: t('web.payments.amount'), number: i + 1 })} value={c.amount} onChange={(e) => setCost(c.key, { amount: e.target.value })} /></Field>
            <Field><input maxLength={200} aria-label={t('web.buy.lineOf', { field: t('web.payments.note'), number: i + 1 })} value={c.note} onChange={(e) => setCost(c.key, { note: e.target.value })} /></Field>
            <button type="button" className="icon-button" aria-label={t('web.buy.removeLine', { number: i + 1 })} onClick={() => setCosts(costs.filter((x) => x.key !== c.key))}><X className="size-4" aria-hidden="true" /></button>
          </div>
        ))}</div>}
      </Card>
      <p className="text-base font-semibold">{t('web.buy.lineTotal')}: {money(Math.round(total * 1000) / 1000, head.currency)}</p>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <button className="tool-button bg-brand-700" disabled={action.busy || !good || !head.supplierNumber.trim()}>{t('web.places.save')}</button>
    </form>
  )
}
