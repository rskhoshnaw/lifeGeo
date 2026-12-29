import { useCallback, useState, type FormEvent } from 'react'
import { ArrowRight, Plus, X } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type GoodsReceipt, type Me, type PurchaseOrderDetail, type PurchaseOrderItem } from '../api/admin.ts'
import { receiptSheet } from './documentData.ts'
import { PaperButton } from './PaperButton.tsx'
import { t, type TextKey } from '../i18n.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { amount } from './money.ts'
import { AddButton, Card, Facts, PageHead } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { askReverse, BackBadge, DocNumber, ltr, MoreRows } from './purchaseParts.tsx'
import { parseQuantity } from './quantity.ts'
import { LoadFailed, LoadState, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { usePages } from './usePages.ts'

/** Goods that came for purchase orders, with their batches (plan step 5.153). */
export function GoodsReceipts({ admin, me, onNew, onReturn, onChanged }: { admin: AdminApi; me: Me; onNew: () => void; onReturn: (receiptId: string) => void; onChanged: () => void }) {
  const receive = can(me, ...Permissions.receiveGoods)
  const [open, setOpen] = useState<string | null>(null)
  const list = usePages(useCallback((before?: number) => admin.goodsReceipts({}, before), [admin]))
  return (
    <Block title={t('web.soon.tabGrn')} hint={t('web.soon.grnHint')} end={receive && <AddButton label={t('web.soon.newGrn')} onClick={onNew} />}>
      <LoadState load={list.first} empty={t('web.buy.noReceipts')} />
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.tabGrn')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.buy.received')}</th><th>{t('web.soon.supplier')}</th><th>{t('web.movements.warehouse')}</th><th>{t('web.soon.po')}</th><th>{t('web.soon.supplierNote')}</th><th>{t('web.payments.status')}</th></tr></thead>
          <tbody>{list.rows.map((r) => (
            <tr key={r.id}>
              <td><DocNumber number={r.number} date={r.date} onOpen={() => setOpen(r.id)} /></td><td className="whitespace-nowrap">{amount(r.quantity)}{r.damaged !== 0 && <span className="block text-red-700">{t('web.buy.damaged')}: {amount(r.damaged)}</span>}</td>
              <td>{r.supplierName}</td><td>{r.warehouseName}</td><td><bdi dir="ltr" className="whitespace-nowrap">{r.orderNumber}</bdi></td><td>{r.deliveryNote ?? '—'}</td><td>{r.reversesId || r.reversedById ? <BackBadge of={r} /> : '—'}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <MoreRows list={list} />
      {open && <ReceiptWindow admin={admin} id={open} mayReverse={receive} mayReturn={can(me, ...Permissions.supplierBills)} onReturn={onReturn} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); list.first.reload(); onChanged() }} />}
    </Block>
  )
}

function ReceiptWindow({ admin, id, mayReverse, mayReturn, onReturn, onClose, onChanged }: { admin: AdminApi; id: string; mayReverse: boolean; mayReturn: boolean; onReturn: (receiptId: string) => void; onClose: () => void; onChanged: () => void }) {
  const load = useLoad(useCallback(() => admin.goodsReceipt(id), [admin, id]))
  const action = useAction()
  const receipt = load.data?.receipt
  const reverse = async (of: GoodsReceipt) => {
    const back = await askReverse(of)
    if (back && await action.run(async () => (await admin.reversePurchasing('goods-receipts', of.id, back), true))) onChanged()
  }
  return (
    <FormModal title={receipt ? `${t('web.buy.returnFrom')} ${ltr(receipt.number)}` : t('web.buy.returnFrom')} wide onClose={onClose}>
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {!load.data && !load.error && <Skeleton />}
      {load.data && receipt && (
        <div className="space-y-5 text-sm">
          <Facts items={[
            [t('web.payments.date'), <bdi key="d" dir="ltr">{receipt.date}</bdi>], [t('web.soon.supplier'), receipt.supplierName], [t('web.movements.warehouse'), receipt.warehouseName], [t('web.soon.po'), <bdi key="o" dir="ltr">{receipt.orderNumber}</bdi>],
            [t('web.soon.supplierNote'), receipt.deliveryNote], [t('web.acc.by'), receipt.createdBy && <bdi key="b" dir="ltr">{receipt.createdBy}</bdi>], [t('web.payments.note'), receipt.note],
            [t('web.payments.status'), receipt.reversesId || receipt.reversedById ? <BackBadge key="r" of={receipt} /> : null],
          ]} />
          <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.soon.sectionGoods')}>
            <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.buy.good')}</th><th>{t('web.buy.damaged')}</th><th>{t('web.buy.batch')}</th><th>{t('web.buy.expiry')}</th></tr></thead>
            <tbody>{load.data.items.map((i) => (
              <tr key={i.id}><td>{i.productName}<span className="block text-slate-600"><bdi dir="ltr">{i.productCode}</bdi></span></td><td className="whitespace-nowrap">{amount(i.quantity)} {i.unit}</td><td>{amount(i.damaged)}</td>
                <td>{i.batch ? <bdi dir="ltr">{i.batch}</bdi> : '—'}</td><td>{i.expiry ? <bdi dir="ltr" className="whitespace-nowrap">{i.expiry}</bdi> : '—'}</td></tr>
            ))}</tbody>
          </table></div>
          {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
          <PaperButton admin={admin} sheet={() => receiptSheet(load.data!)} />{!receipt.reversesId && !receipt.reversedById && <div className="flex flex-wrap gap-2">
            {mayReturn && <button className="tool-button" onClick={() => onReturn(receipt.id)}>{t('web.soon.newSupplierReturn')}</button>}
            {mayReverse && <button className="tool-button danger-button" disabled={action.busy} onClick={() => void reverse(receipt)}>{t('web.gl.reverse')}</button>}
          </div>}
        </div>
      )}
    </FormModal>
  )
}

/** Which order the goods belong to is asked first, then what came. */
export function GoodsReceiptForm({ admin, orderId, onDone, onBack }: { admin: AdminApi; orderId: string | null; onDone: (message: string) => void; onBack: () => void }) {
  const [chosen, setChosen] = useState(orderId ?? '')
  const orders = useLoad(useCallback(async () => {
    const [rows, options] = await Promise.all([admin.purchaseOrders({ status: 'receivable' }), admin.purchasingOptions()])
    return rows.filter((o) => options.warehouses.some((w) => w.id === o.warehouseId && w.mayReceive))
  }, [admin]))
  const load = useLoad(useCallback(async () => (chosen ? admin.purchaseOrder(chosen) : null), [admin, chosen]))
  const detail = load.data?.order.id === chosen ? load.data : null
  return (
    <section className="space-y-6">
      <PageHead title={t('web.soon.newGrn')} note={t('web.buy.receiptNote')}><button className="tool-button" onClick={onBack}><ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />{t('web.ask.back')}</button></PageHead>
      <LoadState load={orders} empty={t('web.buy.nothingToReceive')} />
      {orders.data && orders.data.length > 0 && (
        <Card title={t('web.soon.po')}><div className="grid gap-4 text-sm sm:grid-cols-2">
          <Field><select aria-label={t('web.soon.po')} value={chosen} onChange={(e) => setChosen(e.target.value)}><option value="">—</option>{orders.data.map((o) => <option key={o.id} value={o.id}>{o.number} · {o.supplierName} · {o.warehouseName}</option>)}</select></Field>
        </div></Card>
      )}
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {detail && <ReceiptFields key={detail.order.id} admin={admin} detail={detail} onDone={onDone} />}
    </section>
  )
}

interface Line { key: string; item: PurchaseOrderItem; good: string; damaged: string; batch: string; expiry: string }

function ReceiptFields({ admin, detail, onDone }: { admin: AdminApi; detail: PurchaseOrderDetail; onDone: (message: string) => void }) {
  const today = iraqToday()
  const [id] = useState(() => crypto.randomUUID())
  const [head, setHead] = useState({ date: today, deliveryNote: '', note: '' })
  const line = (item: PurchaseOrderItem): Line => ({ key: crypto.randomUUID(), item, good: '', damaged: '', batch: '', expiry: '' })
  const [lines, setLines] = useState<Line[]>(() => detail.items.filter((i) => i.quantity > i.received).map(line))
  const action = useAction()
  const read = lines.map((l) => ({ ...l, g: parseQuantity(l.good), d: parseQuantity(l.damaged) }))
  const come = (item: PurchaseOrderItem) => read.filter((l) => l.item.id === item.id).reduce((sum, l) => sum + (l.g ?? 0) + (l.d ?? 0), 0)
  const used = read.filter((l) => l.g !== 0 || l.d !== 0)
  const problem = (l: (typeof read)[number]) => {
    const left = l.item.quantity - l.item.received
    if (come(l.item) > left) return t('web.buy.tooMuch', { quantity: amount(left) })
    if (l.item.tracksExpiry && (l.g || l.d) && (!l.batch.trim() || !l.expiry)) return t('web.buy.batchNeeded')
    return null
  }
  const good = used.length > 0 && used.every((l) => l.g !== null && l.d !== null && !problem(l))
  const set = (key: string, change: Partial<Line>) => setLines(lines.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const named = (field: TextKey, l: Line) => t('web.gl.lineField', { field: t(field), number: `${lines.indexOf(lines.find((x) => x.key === l.key)!) + 1} (${l.item.productName})` })
  async function submit(event: FormEvent) {
    event.preventDefault()
    const saved = await action.run(async () => {
      await admin.receiveGoods({ id, orderId: detail.order.id, date: head.date, deliveryNote: head.deliveryNote.trim() || null, note: head.note.trim() || null,
        items: used.map((l) => ({ orderItemId: l.item.id, batch: l.batch.trim() || null, expiry: l.expiry || null, quantity: l.g!, damaged: l.d! })) })
      return true
    })
    if (saved) onDone(t('web.buy.receiptSaved'))
  }
  return (
    <form className="space-y-5 text-sm" onSubmit={(e) => void submit(e)}>
      <Card title={t('web.soon.sectionReceipt')} note={`${detail.order.supplierName} · ${detail.order.warehouseName}`}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field><input type="date" required min={detail.order.date} max={today} aria-label={t('web.payments.date')} value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
          <Field><input aria-label={t('web.soon.supplierNote')} maxLength={80} value={head.deliveryNote} onChange={(e) => setHead({ ...head, deliveryNote: e.target.value })} /></Field>
          <Field><input aria-label={t('web.payments.note')} maxLength={500} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} /></Field>
        </div>
      </Card>
      <Card title={t('web.soon.sectionGoods')}>
        <div className="space-y-4">{read.map((l, i) => {
          const again = lines.findIndex((x) => x.item.id === l.item.id) < i
          const wrong = problem(l)
          return (
            <div key={l.key} className="space-y-3 border-b pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p><span className="font-semibold">{l.item.productName}</span> <bdi dir="ltr" className="text-slate-600">{l.item.productCode}</bdi> · {t('web.buy.stillToCome')}: {amount(l.item.quantity - l.item.received)} {l.item.unit}</p>
                {again ? <button type="button" className="icon-button" aria-label={t('web.buy.removeLine', { number: i + 1 })} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><X className="size-4" aria-hidden="true" /></button>
                  : <button type="button" className="tool-button" aria-label={t('web.buy.secondBatchOf', { name: l.item.productName })} onClick={() => setLines([...lines.slice(0, i + 1), line(l.item), ...lines.slice(i + 1)])}><Plus className="size-4" aria-hidden="true" />{t('web.buy.secondBatch')}</button>}
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Field><input type="number" dir="ltr" min={0} step="any" aria-label={named('web.buy.good', l)} value={l.good} onChange={(e) => set(l.key, { good: e.target.value })} /></Field>
                <Field><input type="number" dir="ltr" min={0} step="any" aria-label={named('web.buy.damaged', l)} value={l.damaged} onChange={(e) => set(l.key, { damaged: e.target.value })} /></Field>
                <Field><input dir="ltr" maxLength={40} aria-label={named('web.buy.batch', l)} value={l.batch} onChange={(e) => set(l.key, { batch: e.target.value })} /></Field>
                <Field><input type="date" aria-label={named('web.buy.expiry', l)} value={l.expiry} onChange={(e) => set(l.key, { expiry: e.target.value })} /></Field>
              </div>
              {wrong && <p role="alert" className="text-red-700">{wrong}</p>}
              {l.expiry && l.expiry <= head.date && <p role="status" className="text-amber-800">{t('web.buy.expired')}</p>}
            </div>
          )
        })}</div>
      </Card>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <button className="tool-button bg-brand-700" disabled={action.busy || !good}>{t('web.buy.receive')}</button>
    </form>
  )
}
