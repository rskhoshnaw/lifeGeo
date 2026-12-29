import { useState, type FormEvent } from 'react'
import type { AdminApi, Order } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { askReason } from './ask.tsx'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { SignaturePad } from './SignaturePad.tsx'
import { useAction } from './useLoad.ts'

/** What the driver does with one order from the browser (plan step 5.176): take it, leave, hand it over with a signature, or say why not. The same routes and rules as the phone app. */
export function DriverWork({ admin, order: o, onDone }: { admin: AdminApi; order: Order; onDone: () => void }) {
  const action = useAction(onDone)
  const [handing, setHanding] = useState(false)
  async function fail() {
    const reason = await askReason(t('app.delivery.fail'), t('app.delivery.failPrompt'))
    if (reason) void action.run(() => admin.failDelivery(o.id, reason))
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {action.error && <p role="alert" className="basis-full text-red-700">{action.error}</p>}
      {o.status === 'handed_over' && <button type="button" className="tool-button bg-brand-700" disabled={action.busy} onClick={() => void action.run(() => admin.driverStep(o.id, 'pickup'))}>{t('app.delivery.pickUp')}</button>}
      {o.status === 'picked_up' && <button type="button" className="tool-button bg-brand-700" disabled={action.busy} onClick={() => void action.run(() => admin.driverStep(o.id, 'depart'))}>{t('app.delivery.depart')}</button>}
      {o.status === 'on_the_way' && (
        <>
          <button type="button" className="tool-button bg-brand-700" disabled={action.busy} onClick={() => setHanding(true)}>{t('app.delivery.deliver')}</button>
          <button type="button" className="tool-button text-red-700" disabled={action.busy} onClick={() => void fail()}>{t('app.delivery.fail')}</button>
        </>
      )}
      {handing && <FormModal title={`${t('app.delivery.deliver')} · ${o.number}`} onClose={() => setHanding(false)}><HandOver admin={admin} order={o} onDone={() => { setHanding(false); onDone() }} /></FormModal>}
    </div>
  )
}

function HandOver({ admin, order: o, onDone }: { admin: AdminApi; order: Order; onDone: () => void }) {
  const most = (line: Order['items'][number]) => line.preparedQuantity ?? line.quantity
  const [given, setGiven] = useState<Record<number, string>>({})
  const [reasons, setReasons] = useState<Record<number, string>>({})
  const [receiver, setReceiver] = useState('')
  const [note, setNote] = useState('')
  const [signature, setSignature] = useState<string | null>(null)
  const action = useAction(onDone)
  const lines = o.items.map((l) => ({ line: l, quantity: given[l.lineNo] === undefined ? most(l) : Number(given[l.lineNo] || NaN), reason: (reasons[l.lineNo] ?? '').trim() }))
  const valid = receiver.trim() !== '' && lines.every((l) => l.quantity >= 0 && l.quantity <= most(l.line) && (l.quantity === most(l.line) || l.reason !== '')) && lines.some((l) => l.quantity > 0)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (valid) void action.run(() => admin.deliverOrder(o.id, { receiverName: receiver.trim(), note: note.trim() || null, signature, lines: lines.map((l) => ({ lineNo: l.line.lineNo, quantity: l.quantity, reason: l.quantity < most(l.line) ? l.reason : null })) }))
  }
  return (
    <form onSubmit={submit} className="space-y-4 text-sm">
      {lines.map(({ line: l, quantity }) => (
        <div key={l.lineNo} className="tile space-y-2">
          <div className="font-semibold"><bdi>{l.productName}</bdi></div>
          <div className="flex flex-wrap items-end gap-3">
            <Field><input aria-label={`${t('app.delivery.delivered')} ${l.productCode}`} type="number" min={0} max={most(l)} step="any" className="w-28" value={given[l.lineNo] ?? String(most(l))} onChange={(e) => setGiven({ ...given, [l.lineNo]: e.target.value })} /></Field>
            {quantity < most(l) && <Field><input aria-label={`${t('app.delivery.reason')} ${l.productCode}`} required maxLength={300} value={reasons[l.lineNo] ?? ''} onChange={(e) => setReasons({ ...reasons, [l.lineNo]: e.target.value })} /></Field>}
          </div>
        </div>
      ))}
      <Field><input aria-label={t('app.delivery.receiver')} required maxLength={100} value={receiver} onChange={(e) => setReceiver(e.target.value)} /></Field>
      <Field><input aria-label={t('app.delivery.note')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="space-y-1"><div className="font-medium">{t('web.field.signature')}</div><SignaturePad onChange={setSignature} /></div>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <button type="submit" className="tool-button bg-brand-700" disabled={!valid || action.busy}>{t('app.delivery.deliver')}</button>
    </form>
  )
}
