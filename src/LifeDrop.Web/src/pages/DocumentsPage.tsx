import { useCallback, useState } from 'react'
import { Printer } from 'lucide-react'
import { can, errorMessage, iraqToday, Permissions, type AdminApi, type Customer, type CustomerReturn, type Me, type Order, type Payment } from '../api/admin.ts'
import { CustomerPicker } from '../components/CustomerPicker.tsx'
import { DocumentSheet } from '../components/DocumentSheet.tsx'
import { creditSheet, deliverySheet, invoiceSheet, paymentSheet, statementSheet, type DocSheet } from '../components/documentData.ts'
import { Field } from '../components/Field.tsx'
import { Block, EmptyTable, NotYet, OpenForm, PlannedForm, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { forms, type FormDef } from '../components/plannedForms.ts'
import { printDocument } from '../components/printDocument.ts'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

type Kind = 'invoice' | 'delivery' | 'purchase' | 'payment' | 'statement' | 'credit'
const labels: Record<Kind, TextKey> = { invoice: 'web.statement.kind.invoice', delivery: 'web.soon.docDelivery', purchase: 'web.soon.docPurchase', payment: 'web.soon.docPayment', statement: 'web.statement.title', credit: 'web.soon.docCredit' }

// Printed documents (design guide 4.26 and 10): real orders, payments, returns and statements on an A4 sheet. Stored templates, number series, sending and the purchase papers have no server side.
export function DocumentsPage({ admin, me, company }: { admin: AdminApi; me: Me; company: string }) {
  const canOrders = can(me, 'orders.read')
  const kinds = (Object.keys(labels) as Kind[]).filter((k) =>
    k === 'purchase' ? true : k === 'payment' ? can(me, ...Permissions.payments) : k === 'credit' ? can(me, ...Permissions.returns) : k === 'statement' ? can(me, ...Permissions.customers) && can(me, ...Permissions.payments) : canOrders)
  const [kind, setKind] = useState<Kind>(kinds[0]!)
  const [form, setForm] = useState<FormDef | null>(null)
  const card = useLoad(useCallback(() => admin.companyCard(company), [admin, company]))
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.documents')} missing={t('web.soon.documents')}><OpenForm form={forms.template} onOpen={setForm} /></PlannedHead>
      <TabbedView name="documents" label={t('web.tab.documents')} value={kind} onChange={(id) => setKind(id as Kind)} items={kinds.map((k) => ({ id: k, label: t(labels[k]) }))}>
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8">
            {kind === 'purchase'
              ? <Block title={t('web.soon.docPurchase')} hint={t('web.soon.docPurchaseHint')}><EmptyTable label={t('web.soon.docPurchase')} columns={['web.movements.product', 'web.expiring.batch', 'web.orders.quantity', 'web.orders.unitPrice', 'web.orders.lineTotal']} /></Block>
              : <RealDocument key={kind} kind={kind} admin={admin} company={card.data?.name ?? company} />}
          </div>
          <aside className="no-print min-w-0 space-y-5 lg:col-span-4">
            <Block title={t('web.soon.numbering')} hint={t('web.soon.numberingHint')}><EmptyTable label={t('web.soon.numbering')} columns={['web.soon.document', 'web.soon.pattern', 'web.soon.nextNumber']} /></Block>
            <Block title={t('web.soon.sendLog')}><EmptyTable label={t('web.soon.sendLog')} columns={['web.payments.date', 'web.soon.sentTo', 'web.audit.actor']} /></Block>
          </aside>
        </div>
      </TabbedView>
      {form && <PlannedForm form={form} onClose={() => setForm(null)} />}
    </section>
  )
}

interface Choice { id: string; name: string; build: () => Promise<DocSheet> }

function RealDocument({ kind, admin, company }: { kind: Exclude<Kind, 'purchase'>; admin: AdminApi; company: string }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [chosen, setChosen] = useState<Choice | null>(null)
  const sheet = useLoad(useCallback(async () => (chosen ? { of: chosen, doc: await chosen.build() } : null), [chosen]))
  const doc = sheet.data?.of === chosen ? sheet.data?.doc : undefined
  function chooseCustomer(c: Customer | null) {
    setCustomer(c)
    setChosen(c && { id: c.id, name: c.name, build: async () => statementSheet(c, await admin.customerStatement(c.id), iraqToday()) })
  }
  return (
    <div className="space-y-5">
      <div className="no-print space-y-5">
        <div className="toolbar">
          {kind === 'statement' ? <CustomerPicker admin={admin} value={customer} onChange={chooseCustomer} /> : <RecordPicker kind={kind} admin={admin} value={chosen} onChange={setChosen} />}
          <button type="button" className="tool-button bg-brand-700" disabled={!doc} onClick={printDocument}><Printer className="size-4" aria-hidden="true" />{t('web.wholesaler.print')}</button>
        </div>
        <NotYet labels={[t('web.soon.sendEmail'), t('web.wholesaler.whatsapp')]} />
        {chosen && sheet.error && <p role="alert" className="text-sm text-red-700">{sheet.error}</p>}
        {!chosen && <p className="panel p-8 text-center text-sm text-slate-600">{t('web.soon.chooseDocument')}</p>}
      </div>
      {doc && <DocumentSheet doc={doc} company={company} />}
    </div>
  )
}

const pageSize = 50
function RecordPicker({ kind, admin, value, onChange }: { kind: 'invoice' | 'delivery' | 'payment' | 'credit'; admin: AdminApi; value: Choice | null; onChange: (choice: Choice | null) => void }) {
  const [older, setOlder] = useState<Choice[]>([])
  const [next, setNext] = useState<(() => Promise<Page>) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const first = useLoad(useCallback(() => readPage(kind, admin), [kind, admin]))
  const options = [...(first.data?.rows ?? []), ...older]
  const more = next ?? (older.length === 0 ? first.data?.next : null) ?? null
  async function loadMore() {
    try {
      const page = await more!()
      setOlder([...older, ...page.rows])
      setNext(() => page.next)
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <>
      <Field wide><select aria-label={t(labels[kind])} value={value?.id ?? ''} onChange={(e) => onChange(options.find((x) => x.id === e.target.value) ?? null)}>
        <option value="">{t('web.soon.choose')}</option>
        {options.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select></Field>
      {more && <button type="button" className="tool-button" onClick={() => void loadMore()}>{t('web.action.loadMore')}</button>}
      {(first.error ?? error) && <p role="alert" className="text-sm text-red-700">{first.error ?? error}</p>}
    </>
  )
}

interface Page { rows: Choice[]; next: (() => Promise<Page>) | null }
type Listed = { id: string; number: string; customerName: string; createdAt: string }
async function readPage(kind: 'invoice' | 'delivery' | 'payment' | 'credit', admin: AdminApi): Promise<Page> {
  const pages = <T extends Listed>(read: (before?: T) => Promise<T[]>, build: (x: T) => Promise<DocSheet>) => {
    const load = async (before?: T): Promise<Page> => {
      const list = await read(before)
      return { rows: list.map((x) => ({ id: x.id, name: `${x.number} · ${x.customerName} · ${x.createdAt.slice(0, 10)}`, build: () => build(x) })), next: list.length >= pageSize ? () => load(list[list.length - 1]) : null }
    }
    return load()
  }
  if (kind === 'payment') return pages((before?: Payment) => admin.payments('', before), async (x) => paymentSheet(x))
  if (kind === 'credit') return pages((before?: CustomerReturn) => admin.returns('approved', undefined, before), async (x) => creditSheet(x))
  return pages((before?: Order) => admin.orders(before), async (x) => (kind === 'invoice' ? invoiceSheet : deliverySheet)(await admin.order(x.id)))   // the list has no lines
}
