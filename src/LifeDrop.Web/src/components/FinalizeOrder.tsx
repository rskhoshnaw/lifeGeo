import { iraqTime } from './when.ts'
import { useState } from 'react'
import { AdminApi, type Order } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { bonusOverLimit, unitLabel } from '../pages/productView.ts'
import { useAction } from './useLoad.ts'
import { SendForApproval } from './WorkApprovals.tsx'

// Checking and finalizing an order (plan steps 5.101 and 5.103), while it is placed or preparing: the visitor's note (where he asks for a bonus or a discount) is shown,
// the manager fixes the bonus (free units) of each line, its batch (دسته) and expiry day, the payment type and a percentage off the whole order. The server computes the net total
// and gives the invoice number at the first finalizing. Whoever finalized it last is shown.
export function FinalizeOrder({ admin, order, onDone }: { admin: AdminApi; order: Order; onDone: () => void }) {
  const [bonus, setBonus] = useState<Record<number, string>>(() => Object.fromEntries(order.items.map((l) => [l.lineNo, String(l.bonus ?? 0)])))
  const [batch, setBatch] = useState<Record<number, string>>(() => Object.fromEntries(order.items.map((l) => [l.lineNo, l.batchNumber ?? ''])))
  const [expiry, setExpiry] = useState<Record<number, string>>(() => Object.fromEntries(order.items.map((l) => [l.lineNo, l.expiryDate?.slice(0, 10) ?? ''])))
  const [percent, setPercent] = useState(String(order.discountPercent ?? 0))
  const [payment, setPayment] = useState<'cash' | 'credit'>(order.paymentType ?? 'credit')
  const action = useAction(onDone)
  const lines = () => order.items.map((l) => ({ lineNo: l.lineNo, bonus: Number(bonus[l.lineNo]), batchNumber: (batch[l.lineNo] ?? '').trim(), expiryDate: expiry[l.lineNo] ?? '' }))
  const over = (l: Order['items'][number]) => bonusOverLimit(Number(bonus[l.lineNo] ?? 0), l.quantity, l.bonusPercent)
  const valid =
    order.items.every((l) => Number.isFinite(Number(bonus[l.lineNo])) && Number(bonus[l.lineNo]) >= 0 && (batch[l.lineNo] ?? '').trim() !== '' && (expiry[l.lineNo] ?? '') !== '') &&
    Number.isFinite(Number(percent)) && Number(percent) >= 0 && Number(percent) <= 100

  return (
    <div className="space-y-2 rounded border border-slate-300 p-3">
      <h4 className="font-semibold">{t('web.finalize.title')}</h4>
      {order.note && <p className="rounded bg-amber-50 p-2">{t('web.finalize.request')}: {order.note}</p>}
      {order.invoiceNumber != null && <p className="font-semibold">{t('web.finalize.invoice', { number: order.invoiceNumber, year: order.invoiceYear ?? '' })}</p>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="table-scroll"><table className="w-full text-start">
        <thead>
          <tr className="border-b">
            <th className="py-1">{t('web.orders.product')}</th>
            <th>{t('web.orders.quantity')}</th>
            <th>{t('web.finalize.bonus')}</th>
            <th>{t('web.finalize.batch')}</th>
            <th>{t('web.finalize.expiry')}</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((l) => (
            <tr key={l.lineNo} className="border-b">
              <td className="py-1">
                {l.productCode} · {l.productName}
              </td>
              <td>
                {l.quantity} {unitLabel(l.unit)}
              </td>
              <td>
                {/* Red while the typed bonus is more than the product's limit (owner request 2026-12-27); after saving the server marks it the same way. */}
                <input
                  aria-label={t('web.finalize.bonusFor', { code: l.productCode })}
                  type="number"
                  min={0}
                  step="any"
                  className={`w-24 rounded border px-2 py-1 ${over(l) ? 'border-red-600 bg-red-50 font-semibold text-red-700' : ''}`}
                  title={over(l) ? t('web.finalize.overLimit') : undefined}
                  value={bonus[l.lineNo] ?? '0'}
                  onChange={(e) => setBonus({ ...bonus, [l.lineNo]: e.target.value })}
                />
                {l.bonusPercent != null && <div className="text-xs text-slate-600">{t('web.finalize.limit', { percent: l.bonusPercent })}</div>}
              </td>
              <td>
                <input aria-label={t('web.finalize.batchFor', { code: l.productCode })} className="w-28 rounded border px-2 py-1" maxLength={40} value={batch[l.lineNo] ?? ''} onChange={(e) => setBatch({ ...batch, [l.lineNo]: e.target.value })} />
              </td>
              <td>
                <input aria-label={t('web.finalize.expiryFor', { code: l.productCode })} type="date" className="rounded border px-2 py-1" value={expiry[l.lineNo] ?? ''} onChange={(e) => setExpiry({ ...expiry, [l.lineNo]: e.target.value })} />
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2">
          {t('web.finalize.payment')}
          <select aria-label={t('web.finalize.payment')} className="rounded border px-2 py-1" value={payment} onChange={(e) => setPayment(e.target.value as 'cash' | 'credit')}>
            <option value="cash">{t('web.payments.method.cash')}</option>
            <option value="credit">{t('web.finalize.paymentCredit')}</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          {t('web.finalize.percent')}
          <input aria-label={t('web.finalize.percent')} type="number" min={0} max={100} step="any" className="w-24 rounded border px-2 py-1" value={percent} onChange={(e) => setPercent(e.target.value)} />
        </label>
      </div>
      <p className="text-slate-600">{t('web.finalize.help')}</p>
      {!valid && <p className="text-slate-600">{t('web.finalize.needBatch')}</p>}
      <button
        className="rounded border px-3 py-1"
        disabled={action.busy || !valid}
        onClick={() => void action.run(() => admin.finalizeOrder(order.id, Number(percent), lines(), payment))}
      >
        {t('web.finalize.save')}
      </button>
      {action.code === 'APPROVAL_REQUIRED' && <SendForApproval admin={admin} request={() => ({ kind: 'order_discount', orderId: order.id, finalize: { discountPercent: Number(percent), lines: lines(), paymentType: payment } })} />}
      {order.finalizedByEmail && <p className="text-slate-600">{t('web.finalize.by', { email: order.finalizedByEmail, at: order.finalizedAt ? iraqTime().format(new Date(order.finalizedAt)) : '' })}</p>}
    </div>
  )
}
