import { useCallback, useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { can, iraqToday, Permissions, supplierReturnReasons, type AdminApi, type Me, type ReturnableItem, type SupplierReturn } from '../api/admin.ts'
import { debitSheet } from './documentData.ts'
import { PaperButton } from './PaperButton.tsx'
import { t, type TextKey } from '../i18n.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { amount, money } from './money.ts'
import { AddButton, Card, Facts, PageHead } from './PageHead.tsx'
import { Block } from './Planned.tsx'
import { askReverse, BackBadge, DocNumber, ltr, MoreRows } from './purchaseParts.tsx'
import { lineAmount, parsePrice, parseQuantity } from './quantity.ts'
import { LoadFailed, LoadState, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'
import { usePages } from './usePages.ts'

/** Goods that went back to a supplier (plan step 5.157). */
export function SupplierReturns({ admin, me, onNew, onChanged }: { admin: AdminApi; me: Me; onNew: () => void; onChanged: () => void }) {
  const write = can(me, ...Permissions.supplierBills)
  const [open, setOpen] = useState<string | null>(null)
  const list = usePages(useCallback((before?: number) => admin.supplierReturns({}, before), [admin]))
  return (
    <Block title={t('web.soon.supplierReturns')} hint={t('web.soon.supplierReturnsHint')} end={write && <AddButton label={t('web.soon.newSupplierReturn')} onClick={onNew} />}>
      <LoadState load={list.first} empty={t('web.buy.noReturns')} />
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.soon.supplierReturns')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.buy.quantity')}</th><th>{t('web.buy.returnMoney')}</th><th>{t('web.soon.supplier')}</th><th>{t('web.returns.reason')}</th><th>{t('web.movements.warehouse')}</th><th>{t('web.payments.status')}</th></tr></thead>
          <tbody>{list.rows.map((r) => (
            <tr key={r.id}><td><DocNumber number={r.number} date={r.date} onOpen={() => setOpen(r.id)} /></td><td>{amount(r.quantity)}</td><td className="whitespace-nowrap">{money(r.total, r.currency)}</td><td>{r.supplierName}</td><td>{t(`web.buy.reason.${r.reason}`)}</td><td>{r.warehouseName}</td>
              <td>{r.reversesId || r.reversedById ? <BackBadge of={r} /> : '—'}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      <MoreRows list={list} />
      {open && <ReturnWindow admin={admin} id={open} write={write} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); list.first.reload(); onChanged() }} />}
    </Block>
  )
}

function ReturnWindow({ admin, id, write, onClose, onChanged }: { admin: AdminApi; id: string; write: boolean; onClose: () => void; onChanged: () => void }) {
  const load = useLoad(useCallback(() => admin.supplierReturn(id), [admin, id]))
  const action = useAction()
  const found = load.data?.return
  const reverse = async (of: SupplierReturn) => {
    const back = await askReverse(of)
    if (back && await action.run(async () => (await admin.reversePurchasing('supplier-returns', of.id, back), true))) onChanged()
  }
  return (
    <FormModal title={found ? `${t('web.soon.supplierReturns')} ${ltr(found.number)}` : t('web.soon.supplierReturns')} wide onClose={onClose}>
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {!load.data && !load.error && <Skeleton />}
      {load.data && found && (
        <div className="space-y-5 text-sm">
          <Facts items={[
            [t('web.payments.date'), <bdi key="d" dir="ltr">{found.date}</bdi>], [t('web.soon.supplier'), found.supplierName], [t('web.buy.returnFrom'), <bdi key="r" dir="ltr">{found.receiptNumber}</bdi>], [t('web.returns.reason'), t(`web.buy.reason.${found.reason}`)],
            [t('web.buy.returnMoney'), money(found.total, found.currency)], [t('web.acc.by'), found.createdBy && <bdi key="b" dir="ltr">{found.createdBy}</bdi>], [t('web.payments.note'), found.note],
            [t('web.payments.status'), found.reversesId || found.reversedById ? <BackBadge key="s" of={found} /> : null],
          ]} />
          <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.soon.sectionGoods')}>
            <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.buy.good')}</th><th>{t('web.buy.damaged')}</th><th>{t('web.buy.batch')}</th><th>{t('web.buy.unitPrice')}</th><th>{t('web.buy.returnMoney')}</th></tr></thead>
            <tbody>{load.data.items.map((i, n) => (
              <tr key={n}><td>{i.productName}<span className="block text-slate-600"><bdi dir="ltr">{i.productCode}</bdi></span></td><td>{amount(i.quantity)}</td><td>{amount(i.damaged)}</td><td>{i.batch ? <bdi dir="ltr">{i.batch}</bdi> : '—'}</td>
                <td className="whitespace-nowrap">{money(i.unitPrice, found.currency)}</td><td className="whitespace-nowrap">{money(i.amount, found.currency)}</td></tr>
            ))}</tbody>
          </table></div>
          {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
          <PaperButton admin={admin} sheet={() => debitSheet(load.data!)} />{write && !found.reversesId && !found.reversedById && <button className="tool-button danger-button" disabled={action.busy} onClick={() => void reverse(found)}>{t('web.gl.reverse')}</button>}
        </div>
      )}
    </FormModal>
  )
}

export function SupplierReturnForm({ admin, receiptId, onDone, onBack }: { admin: AdminApi; receiptId: string | null; onDone: (message: string) => void; onBack: () => void }) {
  const [chosen, setChosen] = useState(receiptId ?? '')
  const receipts = useLoad(useCallback(async () => {
    const rows = (await admin.goodsReceipts()).filter((r) => !r.reversesId && !r.reversedById)
    return receiptId && !rows.some((r) => r.id === receiptId) ? [(await admin.goodsReceipt(receiptId)).receipt, ...rows] : rows
  }, [admin, receiptId]))
  const load = useLoad(useCallback(async () => (chosen ? { of: chosen, items: await admin.returnableGoods(chosen) } : null), [admin, chosen]))
  return (
    <section className="space-y-6">
      <PageHead title={t('web.soon.newSupplierReturn')} note={t('web.buy.returnNote')}><button className="tool-button" onClick={onBack}><ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />{t('web.ask.back')}</button></PageHead>
      <LoadState load={receipts} empty={t('web.buy.noReceipts')} />
      {receipts.data && receipts.data.length > 0 && <Card title={t('web.buy.returnFrom')}><div className="grid gap-4 text-sm sm:grid-cols-2">
        <Field><select aria-label={t('web.buy.returnFrom')} value={chosen} onChange={(e) => setChosen(e.target.value)}><option value="">—</option>{receipts.data.map((r) => <option key={r.id} value={r.id}>{r.number} · {r.supplierName} · {r.date}</option>)}</select></Field>
      </div></Card>}
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {load.data?.of === chosen && <ReturnFields key={chosen} admin={admin} receiptId={chosen} from={receipts.data?.find((r) => r.id === chosen)?.date} items={load.data.items} onDone={onDone} />}
    </section>
  )
}

function ReturnFields({ admin, receiptId, from, items, onDone }: { admin: AdminApi; receiptId: string; from?: string; items: ReturnableItem[]; onDone: (message: string) => void }) {
  const today = iraqToday()
  const [id] = useState(() => crypto.randomUUID())
  const [head, setHead] = useState({ date: today, reason: '', note: '' })
  const [typed, setTyped] = useState<Record<string, { good: string; damaged: string; price: string }>>({})
  const action = useAction()
  const lines = items.map((i) => {
    const x = typed[i.receiptItemId] ?? { good: '', damaged: '', price: String(i.price) }
    const [g, d, p] = [parseQuantity(x.good), parseQuantity(x.damaged), x.price.trim() ? parsePrice(x.price, i.currency) : null]
    return { i, x, g, d, p, billed: Math.max(0, (g ?? 0) + (d ?? 0) - i.unbilled) }
  })
  const used = lines.filter((l) => l.g !== 0 || l.d !== 0)
  const good = used.length > 0 && used.every((l) => l.g !== null && l.d !== null && l.p !== null && l.g <= Math.min(l.i.good, l.i.inStock) && l.d <= l.i.damaged)
  const currency = items[0]?.currency ?? 'IQD'
  const total = used.reduce((sum, l) => sum + lineAmount(l.billed, l.p ?? 0), 0)
  const named = (field: TextKey, i: ReturnableItem) => `${t(field)} · ${i.productName}${i.batch ? ` · ${i.batch}` : ''}`
  async function submit(event: FormEvent) {
    event.preventDefault()
    const saved = await action.run(async () => {
      await admin.createSupplierReturn({ id, receiptId, date: head.date, reason: head.reason, note: head.note.trim() || null, items: used.map((l) => ({ receiptItemId: l.i.receiptItemId, quantity: l.g!, damaged: l.d!, unitPrice: l.p! })) })
      return true
    })
    if (saved) onDone(t('web.buy.returnSaved'))
  }
  return (
    <form className="space-y-5 text-sm" onSubmit={(e) => void submit(e)}>
      <Card title={t('web.soon.sectionReturn')}><div className="grid gap-4 sm:grid-cols-3">
        <Field><input type="date" required min={from} max={today} aria-label={t('web.payments.date')} value={head.date} onChange={(e) => setHead({ ...head, date: e.target.value })} /></Field>
        <Field><select required aria-label={t('web.returns.reason')} value={head.reason} onChange={(e) => setHead({ ...head, reason: e.target.value })}><option value="">—</option>{supplierReturnReasons.map((r) => <option key={r} value={r}>{t(`web.buy.reason.${r}`)}</option>)}</select></Field>
        <Field><input aria-label={t('web.payments.note')} maxLength={500} value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} /></Field>
      </div></Card>
      <Card title={t('web.soon.sectionGoods')}>
        <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.soon.sectionGoods')}>
          <thead><tr><th>{t('web.buy.product')}</th><th>{t('web.buy.good')}</th><th>{t('web.buy.damaged')}</th><th>{t('web.buy.unitPrice')}</th><th>{t('web.buy.returnMoney')}</th></tr></thead>
          <tbody>{lines.map(({ i, x, p, billed }) => {
            const set = (change: Partial<typeof x>) => setTyped({ ...typed, [i.receiptItemId]: { ...x, ...change } })
            const most = Math.min(i.good, i.inStock)
            return (
              <tr key={i.receiptItemId}>
                <td>{i.productName}<span className="block text-slate-600"><bdi dir="ltr">{[i.productCode, i.batch, i.expiry].filter(Boolean).join(' · ')}</bdi></span><span className="block text-slate-600">{t('web.buy.canReturn')}: {amount(i.good + i.damaged)} · {t('web.buy.inStock', { quantity: amount(i.inStock) })}</span></td>
                <td><input type="number" dir="ltr" className="w-24" min={0} max={most} step="any" disabled={most <= 0} aria-label={named('web.buy.good', i)} value={x.good} onChange={(e) => set({ good: e.target.value })} /></td>
                <td><input type="number" dir="ltr" className="w-24" min={0} max={i.damaged} step="any" disabled={i.damaged <= 0} aria-label={named('web.buy.damaged', i)} value={x.damaged} onChange={(e) => set({ damaged: e.target.value })} /></td>
                <td><input inputMode="decimal" dir="ltr" className="w-28" aria-label={named('web.buy.unitPrice', i)} aria-invalid={p === null} value={x.price} onChange={(e) => set({ price: e.target.value })} /></td>
                <td className="whitespace-nowrap">{money(lineAmount(billed, p ?? 0), i.currency)}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
        <p className="text-base font-semibold">{t('web.buy.returnMoney')}: {money(Math.round(total * 1000) / 1000, currency)}</p>
      </Card>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <button className="tool-button bg-brand-700" disabled={action.busy || !good || !head.reason}>{t('web.places.save')}</button>
    </form>
  )
}
