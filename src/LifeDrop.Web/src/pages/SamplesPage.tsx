import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Field } from '../components/Field.tsx'
import { askReason } from '../components/ask.tsx'
import { LoadState } from '../components/states.tsx'
import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, can, errorMessage, iraqToday, Permissions, type Me, type Sample } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { unitLabel } from './productView.ts'

// Pharma samples (plan step 2.6): what reps gave to customers. Reps record them in the app; here managers read the list and void a record with a reason.
export function SamplesPage({ admin, me, startNew = false }: { admin: AdminApi; me: Me; startNew?: boolean }) {
  const first = useLoad(useCallback(() => admin.samples(), [admin]))
  const [more, setMore] = useState<Sample[]>([])
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(startNew)
  const [saved, setSaved] = useState(false)
  const reload = () => {
    setMore([])
    setDone(false)
    first.reload()
  }
  const action = useAction(reload)
  const items = [...(first.data ?? []), ...more]
  const manage = can(me, ...Permissions.manageSamples)

  async function loadMore() {
    try {
      const page = await admin.samples(items[items.length - 1])
      setMore([...more, ...page])
      if (page.length < 50) setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function voidSample(sample: Sample) {
    const reason = await askReason(t('web.samples.voidAction', { number: sample.number }), t('web.samples.reasonPrompt'), { confirm: t('web.samples.void') })
    if (reason) void action.run(() => admin.voidSample(sample.id, reason))
  }

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.samples.title')}>
        {can(me, ...Permissions.recordSamples) && <AddButton label={t('web.c360.newSample')} onClick={() => { setSaved(false); setCreating(true) }} />}
      </PageHead>
      {saved && <p role="status" className="tile text-sm text-green-800">{t('web.samples.recorded')}</p>}
      {(error || action.error) && <p role="alert" className="text-sm text-red-700">{error ?? action.error}</p>}
      {creating && (
        <FormModal title={t('web.c360.newSample')} wide onClose={() => setCreating(false)}>
          <NewSample admin={admin} onRecorded={() => { setCreating(false); setSaved(true); reload() }} />
        </FormModal>
      )}
      <LoadState load={first} empty={t('web.samples.none')} />
      {items.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.samples.number')}</th>
              <th>{t('web.samples.customer')}</th>
              <th>{t('web.samples.product')}</th>
              <th>{t('web.samples.quantity')}</th>
              <th>{t('web.samples.recipient')}</th>
              <th>{t('web.samples.batch')}</th>
              <th>{t('web.samples.expiry')}</th>
              <th>{t('web.samples.by')}</th>
              <th>{t('web.samples.date')}</th>
              <th>{t('web.samples.status')}</th>
              {manage && <th />}
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id} className="border-b">
                <td className="py-2">{s.number}</td>
                <td>
                  {s.customerCode} · {s.customerName}
                </td>
                <td>
                  {s.productCode} · {s.productName}
                </td>
                <td>
                  {s.quantity} {unitLabel(s.unit)}
                </td>
                <td>{s.recipientName ?? ''}</td>
                <td>{s.batchNumber ?? ''}</td>
                <td>{s.expiryDate ?? ''}</td>
                <td>{s.distributedByEmail ?? ''}</td>
                <td>{s.createdAt.slice(0, 10)}</td>
                <td>
                  <Status value={s.status}>{t(`web.samples.status.${s.status}` as TextKey)}</Status>
                  {s.voidReason ? ` · ${s.voidReason}` : ''}
                </td>
                {manage && (
                  <td className="text-end">
                    {s.status === 'given' && (
                      <button className="rounded border px-2 py-1" aria-label={t('web.samples.voidAction', { number: s.number })} disabled={action.busy} onClick={() => voidSample(s)}>
                        {t('web.samples.void')}
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {items.length >= 50 && !done && (
        <button className="rounded border px-3 py-1 text-sm" onClick={() => void loadMore()}>
          {t('web.action.loadMore')}
        </button>
      )}
    </section>
  )
}

// A sample recorded from the panel (plan step 4.13), for example by a manager who gives one during a visit with a rep. The same route as the phone app's; without a position.
// `fixedCustomer`: the form is for this customer only (opened from the customer's file).
export function NewSample({ admin, onRecorded, fixedCustomer }: { admin: AdminApi; onRecorded: () => void; fixedCustomer?: { id: string; code: string; name: string } }) {
  const customers = useLoad(useCallback(() => admin.customers(), [admin]))
  const products = useLoad(useCallback(() => admin.products(false), [admin]))
  const empty = { customerId: fixedCustomer?.id ?? '', productId: '', quantity: '', recipientName: '', batchNumber: '', expiryDate: '', note: '' }
  const [form, setForm] = useState(empty)
  // One reference per form: a retry of a lost answer does not record a second sample.
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID())
  const [recorded, setRecorded] = useState(false)
  const action = useAction()
  const quantity = Number(form.quantity)
  const ready = form.customerId !== '' && form.productId !== '' && quantity > 0 && (form.expiryDate === '' || form.expiryDate >= iraqToday())

  async function save(e: FormEvent) {
    e.preventDefault()
    setRecorded(false)
    const done = await action.run(async () => {
      await admin.recordSample({
        customerId: form.customerId,
        productId: form.productId,
        quantity,
        recipientName: form.recipientName.trim() || null,
        batchNumber: form.batchNumber.trim() || null,
        expiryDate: form.expiryDate || null,
        note: form.note.trim() || null,
        clientRef,
      })
      return true
    })
    if (done) {
      setForm(empty)
      setClientRef(crypto.randomUUID())
      setRecorded(true)
      onRecorded()
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{t('web.samples.new')}</h3>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      {recorded && <p role="status" className="text-green-700">{t('web.samples.recorded')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.samples.customer')} required className="rounded border px-2 py-1" disabled={!!fixedCustomer} value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })}>
          {!fixedCustomer && <option value="">{t('web.samples.chooseCustomer')}</option>}
          {(fixedCustomer ? [fixedCustomer] : (customers.data ?? [])).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.name}
            </option>
          ))}
        </select></Field>
        <Field><select aria-label={t('web.samples.product')} required className="rounded border px-2 py-1" value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
          <option value="">{t('web.samples.chooseProduct')}</option>
          {(products.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {p.name}
            </option>
          ))}
        </select></Field>
        <Field><input type="number" min="0" step="0.001" aria-label={t('web.samples.quantity')} required className="w-28 rounded border px-2 py-1" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
        <Field><input aria-label={t('web.samples.recipient')} className="rounded border px-2 py-1" maxLength={100} value={form.recipientName} onChange={(e) => setForm({ ...form, recipientName: e.target.value })} /></Field>
        <Field><input aria-label={t('web.samples.batch')} className="w-32 rounded border px-2 py-1" maxLength={50} value={form.batchNumber} onChange={(e) => setForm({ ...form, batchNumber: e.target.value })} /></Field>
        <Field><input type="date" aria-label={t('web.samples.expiry')} className="rounded border px-2 py-1" min={iraqToday()} value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} /></Field>
        <Field wide><input aria-label={t('web.samples.note')} className="min-w-48 flex-1 rounded border px-2 py-1" maxLength={500} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
        <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={!ready || action.busy}>
          {t('web.samples.record')}
        </button>
      </div>
    </form>
  )
}
