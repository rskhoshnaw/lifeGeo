import { useCallback, useState } from 'react'
import { Printer } from 'lucide-react'
import { can, errorMessage, iraqToday, Permissions, type AdminApi, type Customer, type CustomerReturn, type GoodsReceipt, type JournalEntry, type Me, type Order, type PaperKind, type Payment, type PurchaseOrder, type SupplierPayment, type SupplierReturn } from '../api/admin.ts'
import { CustomerPicker } from '../components/CustomerPicker.tsx'
import { DocumentSheet } from '../components/DocumentSheet.tsx'
import { creditSheet, debitSheet, deliverySheet, invoiceSheet, journalSheet, paymentSheet, purchaseOrderSheet, receiptSheet, statementSheet, supplierPaymentSheet, supplierStatementSheet, type DocSheet } from '../components/documentData.ts'
import { Field } from '../components/Field.tsx'
import { DocumentTemplates } from '../components/DocumentTemplates.tsx'
import { dress } from '../components/papers.ts'
import { PageHead } from '../components/PageHead.tsx'
import { Block, TabbedView } from '../components/Planned.tsx'
import { SendPaper } from '../components/SendPaper.tsx'
import { SentPapers } from '../components/SentPapers.tsx'
import { paperNames } from './PublicPaperPage.tsx'
import { entryKind } from '../components/ledger.ts'
import { printDocument } from '../components/printDocument.ts'
import { ltr } from '../components/purchaseParts.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

type Kind = PaperKind
type Listed = Exclude<PaperKind, 'statement'>
type View = Kind | 'templates' | 'sent'
const labels = paperNames
/** Which records a paper is made of, so who may read them may print it. */
const needs: Record<Kind, (me: Me) => boolean> = {
  invoice: (me) => can(me, 'orders.read'), delivery: (me) => can(me, 'orders.read'), payment: (me) => can(me, ...Permissions.payments), credit: (me) => can(me, ...Permissions.returns),
  statement: (me) => can(me, ...Permissions.customers) && can(me, ...Permissions.payments),
  order: (me) => can(me, ...Permissions.purchasing), receipt: (me) => can(me, ...Permissions.purchasing), supplierPayment: (me) => can(me, ...Permissions.purchasePrices), supplierStatement: (me) => can(me, ...Permissions.purchasePrices), debit: (me) => can(me, ...Permissions.purchasePrices),
  journal: (me) => can(me, ...Permissions.finance),
}
// How the server numbers the documents (decision 17). Only the shape: the next number is known when the document is saved.
const numbers: [TextKey, string, boolean][] = [['web.doc.order', 'O-000001', false], ['web.soon.docPayment', 'P-000001', false], ['web.soon.docCredit', 'R-000001', false], ['web.soon.po', 'PO-2026-00001', true], ['web.buy.returnFrom', 'GR-2026-00001', true],
  ['web.soon.bill', 'SB-2026-00001', true], ['web.doc.supplierPayment', 'SP-2026-00001', true], ['web.doc.debitNote', 'PR-2026-00001', true], ['web.doc.journal', 'JV-2026-00001', true]]

// Printed documents (design guide 4.26 and 10): real records on an A4 sheet, of sales, purchasing and accounting. Their look, the QR code and sending are step 5.171.
export function DocumentsPage({ admin, me, company }: { admin: AdminApi; me: Me; company: string }) {
  const kinds = (Object.keys(labels) as Kind[]).filter((k) => needs[k](me))
  const [view, setView] = useState<View>(kinds[0] ?? 'templates')
  const [version, setVersion] = useState(0)
  const card = useLoad(useCallback(() => admin.companyCard(company), [admin, company]))
  const name = card.data?.name ?? company
  const items = [...kinds.map((k) => ({ id: k as View, label: t(labels[k]) })), { id: 'sent' as View, label: t('web.paper.sent') }, { id: 'templates' as View, label: t('web.paper.templates') }]
  return (
    <section className="space-y-6 p-6">
      <div className="no-print"><PageHead title={t('web.tab.documents')} note={t('web.paper.pageNote')} /></div>
      <TabbedView name="documents" label={t('web.tab.documents')} value={view} onChange={(id) => setView(id as View)} items={items}>
        {view === 'sent' ? <SentPapers admin={admin} /> : view === 'templates' ? (
          <div className="space-y-6">
            <DocumentTemplates admin={admin} company={name} kinds={(Object.keys(labels) as Kind[]).map((k) => ({ id: k, label: t(labels[k]) }))} onSaved={() => setVersion((v) => v + 1)} />
            <Block title={t('web.soon.numbering')} hint={t('web.soon.numberingHint')}>
              <div className="table-scroll"><table className="w-full text-sm" aria-label={t('web.soon.numbering')}>
                <thead><tr><th>{t('web.soon.document')}</th><th>{t('web.soon.pattern')}</th><th>{t('web.doc.rule')}</th></tr></thead>
                <tbody>{numbers.map(([label, shape, yearly]) => <tr key={label}><td>{t(label)}</td><td className="whitespace-nowrap"><bdi dir="ltr">{shape}</bdi></td><td>{t(yearly ? 'web.doc.eachYear' : 'web.doc.running')}</td></tr>)}</tbody>
              </table></div>
            </Block>
          </div>
        ) : <RealDocument key={`${view} ${version}`} kind={view} admin={admin} company={name} />}
      </TabbedView>
    </section>
  )
}

interface Choice { id: string; name: string; build: () => Promise<DocSheet> }

function RealDocument({ kind, admin, company }: { kind: Kind; admin: AdminApi; company: string }) {
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [chosen, setChosen] = useState<Choice | null>(null)
  const sheet = useLoad(useCallback(async () => (chosen ? { of: chosen, ...(await dress(admin, [await chosen.build()]))[0]! } : null), [admin, chosen]))
  const paper = sheet.data?.of === chosen ? sheet.data : undefined
  const doc = paper?.doc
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
          <SendPaper key={doc?.source?.id} admin={admin} doc={doc} company={paper?.letter.legalName ?? company} />
        </div>
        {chosen && sheet.error && <p role="alert" className="text-sm text-red-700">{sheet.error}</p>}
        {!chosen && <p className="panel p-8 text-center text-sm text-slate-600">{t('web.soon.chooseDocument')}</p>}
      </div>
      {paper && <DocumentSheet doc={paper.doc} company={company} letter={paper.letter} check={paper.check} />}
    </div>
  )
}

const pageSize = 50
function RecordPicker({ kind, admin, value, onChange }: { kind: Listed; admin: AdminApi; value: Choice | null; onChange: (choice: Choice | null) => void }) {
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
async function readPage(kind: Listed, admin: AdminApi): Promise<Page> {
  const pages = <T extends { id: string; number: string }>(read: (before?: T) => Promise<T[]>, name: (x: T) => string, build: (x: T) => Promise<DocSheet>) => {
    const load = async (before?: T): Promise<Page> => {
      const list = await read(before)
      return { rows: list.map((x) => ({ id: x.id, name: `${x.number} · ${name(x)}`, build: () => build(x) })), next: list.length >= pageSize ? () => load(list[list.length - 1]) : null }
    }
    return load()
  }
  const sold = (x: { customerName: string; createdAt: string }) => `${x.customerName} · ${ltr(x.createdAt.slice(0, 10))}`
  const bought = (x: { supplierName: string; date: string }) => `${x.supplierName} · ${ltr(x.date)}`
  if (kind === 'supplierStatement') return { rows: (await admin.suppliers()).map((x) => ({ id: x.id, name: x.name, build: async () => supplierStatementSheet(x.name, await admin.supplierStatement(x.id), iraqToday(), x.id) })), next: null }
  if (kind === 'order') return pages((before?: PurchaseOrder) => admin.purchaseOrders({}, before?.seq), bought, async (x) => purchaseOrderSheet(await admin.purchaseOrder(x.id)))
  if (kind === 'receipt') return pages((before?: GoodsReceipt) => admin.goodsReceipts({}, before?.seq), bought, async (x) => receiptSheet(await admin.goodsReceipt(x.id)))
  if (kind === 'supplierPayment') return pages((before?: SupplierPayment) => admin.supplierPayments({}, before?.seq), bought, async (x) => supplierPaymentSheet(x))
  if (kind === 'debit') return pages((before?: SupplierReturn) => admin.supplierReturns({}, before?.seq), bought, async (x) => debitSheet(await admin.supplierReturn(x.id)))
  if (kind === 'journal') return pages((before?: JournalEntry) => admin.journals({ from: '', to: '', q: '' }, before?.seq), (x) => `${x.description ?? entryKind(x)} · ${ltr(x.date)}`, async (x) => journalSheet(await admin.journal(x.id)))
  if (kind === 'payment') return pages((before?: Payment) => admin.payments('', before), sold, async (x) => paymentSheet(x))
  if (kind === 'credit') return pages((before?: CustomerReturn) => admin.returns('approved', undefined, before), sold, async (x) => creditSheet(x))
  return pages((before?: Order) => admin.orders(before), sold, async (x) => (kind === 'invoice' ? invoiceSheet : deliverySheet)(await admin.order(x.id)))   // the list has no lines
}
