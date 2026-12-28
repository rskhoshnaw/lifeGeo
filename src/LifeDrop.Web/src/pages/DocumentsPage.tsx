import { useCallback, useState, type ReactNode } from 'react'
import { Hash, History, Mail, MessageCircle, Printer } from 'lucide-react'
import qrcode from 'qrcode-generator'
import { can, Permissions, type AdminApi, type Customer, type Me, type Order } from '../api/admin.ts'
import { CustomerPick } from '../components/CustomerPick.tsx'
import { Field } from '../components/Field.tsx'
import { amount, number, printPaper, word } from '../components/figures.ts'
import { Block, SoonButton, SoonFields, SoonHead } from '../components/Planned.tsx'
import { Logo } from '../components/Shell.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { t, type TextKey } from '../i18n.ts'
import { unitLabel } from './productView.ts'

type Kind = 'invoice' | 'delivery' | 'purchase' | 'voucher' | 'statement' | 'credit'
const kinds: Kind[] = ['invoice', 'delivery', 'purchase', 'voucher', 'statement', 'credit']
const page: Record<Kind, string | null> = { invoice: 'orders', delivery: 'orders', purchase: null, voucher: 'payments', statement: 'customers', credit: 'returns' }
const text = (id: string) => t(`web.documents.${id}` as TextKey)
const time = iraqTime()
const at = (value: string) => time.format(new Date(value))

export interface Company { code: string; name: string | null; phone: string | null }
/** What stands on the sheet; `warning` is shown beside it, `blocked` also keeps it from being printed. */
interface Sheet {
  number: string; date: string | null; party: [string, ReactNode][]; refs: [string, ReactNode][]
  heads: string[]; rows: ReactNode[][]; totals: [string, string][]; note?: string | null; signs: string[]
  steps: { at: string; text: string }[]; warning?: string; blocked?: boolean
}

// Document templates (design guide 4.26 and 10, docs/INVOICE-FORMAT.md): A4 sheets filled from existing records. Not on the server: saved templates, editable
// numbering, sending, a rate between the two currencies, and the documents of purchasing and the ledger.
export function DocumentsPage({ admin, me, pages, company }: { admin: AdminApi; me: Me; pages: string[]; company: Company }) {
  const [kind, setKind] = useState<Kind>('invoice')
  const [chosen, setChosen] = useState('')
  const [customer, setCustomer] = useState<Customer | null>(null)
  const needed = page[kind]
  const allowed = needed === null || (pages.includes(needed) && (kind !== 'statement' || can(me, ...Permissions.payments)))
  const list = useLoad(useCallback(async () => {
    if (!allowed) return { needed, items: [] }
    const items = needed === 'orders' ? (await admin.orders()).filter((o) => o.status !== 'cancelled').map((o) => ({ id: o.id, name: `${o.number} · ${o.customerName}` }))
      : needed === 'payments' ? (await admin.payments('')).map((p) => ({ id: p.id, name: `${p.number} · ${p.customerName}` }))
      : needed === 'returns' ? (await admin.returns('approved')).map((r) => ({ id: r.id, name: `${r.number} · ${r.customerName}` }))
      : []
    return { needed, items }
  }, [admin, allowed, needed]))
  const wanted = kind === 'statement' ? (customer?.id ?? '') : chosen
  const sheet = useLoad(useCallback(async () => {
    const key = `${kind}:${wanted}`
    return { key, sheet: wanted && allowed ? await readSheet(admin, kind, wanted, customer) : null }
  }, [admin, kind, wanted, allowed, customer]))
  const shown = sheet.data?.key === `${kind}:${wanted}` ? sheet.data.sheet : null
  const choose = (next: string) => {
    setKind(next as Kind)
    if (page[next as Kind] !== needed) setChosen('')
  }

  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.documents')} hint={text('hint')} missing={text('missing')}>
        <button className="tool-button bg-brand-700" disabled={!shown || shown.blocked} onClick={printPaper}><Printer className="size-4" aria-hidden="true" />{t('web.wholesaler.print')}</button>
        <SoonButton label={text('email')} icon={Mail} />
        <SoonButton label={text('whatsapp')} icon={MessageCircle} />
      </SoonHead>
      <div className="no-print"><Tabs name="documents" label={t('web.tab.documents')} value={kind} onChange={choose} items={kinds.map((id) => ({ id, label: text(id) }))} /></div>
      {kinds.map((id) => (
        <TabPanel key={id} name="documents" id={id} active={kind === id}>
          {kind === id && (
            <div className="grid items-start gap-6 lg:grid-cols-12">
              <div className="min-w-0 space-y-4 lg:col-span-8">
                {!allowed && <p className="panel p-10 text-center text-slate-600">{t('web.c360.noAccess')}</p>}
                {allowed && needed && (
                  <div className="toolbar no-print">
                    {kind === 'statement'
                      ? <CustomerPick admin={admin} value={customer?.id ?? ''} onChange={setCustomer} />
                      : <Field wide><select aria-label={text('choose')} value={chosen} onChange={(e) => setChosen(e.target.value)}><option value="">{t('web.planned.choose')}</option>{list.data?.needed === needed && list.data.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
                    <p className="text-sm text-slate-600">{kind === 'statement' ? '' : text('lastFifty')}</p>
                  </div>
                )}
                {kind === 'purchase' && <div className="no-print"><SoonFields fields={[{ name: 'orderNumber', type: 'select' }]} /></div>}
                {(list.error || sheet.error) && <p role="alert" className="text-sm text-red-700">{list.error ?? sheet.error}</p>}
                {shown?.warning && <p role="alert" className="no-print rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-800">{shown.warning}</p>}
                {allowed && <Paper kind={kind} company={company} sheet={shown} />}
              </div>
              <div className="no-print min-w-0 space-y-6 lg:col-span-4">
                <Block title={text('numbering')} hint={text('numberingHint')} end={<Hash className="size-5 text-slate-500" aria-hidden="true" />}>
                  <ul className="space-y-2 text-sm">
                    <li className="tile"><div className="font-semibold">{text('invoice')}</div><div className="text-slate-600">{text('invoiceRule')}</div></li>
                    {(['purchase', 'journal'] as const).map((x) => <li key={x} className="tile flex items-center justify-between gap-3"><span className="font-semibold">{text(x)}</span><span>{t('web.reports.noValue')}</span></li>)}
                  </ul>
                </Block>
                <Block title={text('steps')} hint={text('stepsHint')} end={<History className="size-5 text-slate-500" aria-hidden="true" />}>
                  {shown && shown.steps.length > 0
                    ? <ol className="space-y-3 text-sm">{shown.steps.map((s, i) => <li key={i} className="flex gap-3"><span aria-hidden="true" className="mt-2 size-2 shrink-0 rounded-full bg-slate-400" /><div className="min-w-0"><div className="font-medium">{s.text}</div><div className="text-xs text-slate-600">{at(s.at)}</div></div></li>)}</ol>
                    : <p className="text-sm text-slate-600">{text('noSteps')}</p>}
                </Block>
              </div>
            </div>
          )}
        </TabPanel>
      ))}
    </section>
  )
}

const invoiceNumber = (o: Order) => (o.invoiceNumber ? `${o.invoiceNumber}${o.invoiceYear ? ` / ${o.invoiceYear}` : ''}` : null)

async function readSheet(admin: AdminApi, kind: Kind, id: string, customer: Customer | null): Promise<Sheet | null> {
  if (kind === 'invoice' || kind === 'delivery') {
    const o = await admin.order(id)
    const prices = !o.pricesHidden
    const final = invoiceNumber(o)
    const gross = o.grossTotal ?? o.items.reduce((sum, l) => sum + l.lineTotal, 0)
    const withPrices = kind === 'invoice'
    const noBatch = o.items.some((l) => !l.batchNumber || !l.expiryDate)
    const blocked = !final || (withPrices && !prices)
    return {
      number: final ?? t('web.reports.noValue'), date: o.finalizedAt ?? o.createdAt, blocked,
      warning: !final ? text('notFinal') : blocked ? text('hiddenPrices') : noBatch ? text('noBatch') : undefined,
      party: [[word('party'), `${o.customerCode} · ${o.customerName}`]],
      refs: [[t('web.orders.number'), o.number], [text('seller'), o.createdByEmail], [t('web.orders.warehouse'), o.warehouseName], [t('web.orders.driver'), o.driverEmail], ...(withPrices ? [[t('web.payments.method'), o.paymentType ? text(`pay.${o.paymentType}`) : null] as [string, ReactNode]] : [])],
      heads: ['code', 'product', 'unit', 'quantity', 'bonus', ...(withPrices ? ['unitPrice', 'total'] : []), 'batch', 'expiry'].map(word),
      rows: o.items.map((l) => [l.productCode, l.productName, unitLabel(l.unit), number(l.quantity), number(l.bonus ?? 0), ...(withPrices ? [prices ? number(l.unitPrice) : null, prices ? number(l.lineTotal) : null] : []), l.batchNumber ?? '', l.expiryDate ?? '']),
      totals: withPrices && prices
        ? [[text('allQuantity'), number(o.items.reduce((sum, l) => sum + l.quantity, 0))], [text('gross'), amount(gross, o.currency)], [text('discount'), `${number(o.discountPercent ?? 0)}%`], [text('net'), amount(o.total, o.currency)]]
        : [[text('allQuantity'), number(o.items.reduce((sum, l) => sum + l.quantity, 0))]],
      note: o.note, signs: kind === 'invoice' ? ['warehouseSign', 'receiverSign'] : ['warehouseSign', 'driverSign', 'receiverSign'],
      steps: (o.history ?? []).map((h) => ({ at: h.at, text: [t(`web.orders.status.${h.status}` as TextKey), h.actorEmail].filter(Boolean).join(' · ') })),
    }
  }
  if (kind === 'voucher') {
    const p = await admin.payment(id)
    return {
      number: p.number, date: p.createdAt, party: [[word('party'), `${p.customerCode} · ${p.customerName}`]],
      warning: p.status === 'voided' || p.status === 'superseded' ? text('closedPayment') : undefined, blocked: p.status === 'voided' || p.status === 'superseded',
      refs: [[word('type'), t(p.direction === 'out' ? 'web.accounting.kind.refund' : 'web.accounting.kind.receipt')], [t('web.payments.status'), t(`web.payments.status.${p.status}` as TextKey)], [t('web.payments.receivedBy'), p.receivedByEmail]],
      heads: [word('description'), t('web.payments.method'), t('web.payments.reference'), word('total')],
      rows: [[p.orderNumber ?? t('web.payments.noOrder'), t(`web.payments.method.${p.method}` as TextKey), p.reference ?? '', amount(p.amount, p.currency)]],
      totals: [[word('total'), amount(p.amount, p.currency)]], note: p.note, signs: ['cashierSign', 'payerSign'],
      steps: (p.history ?? []).map((h) => ({ at: h.at, text: [t(`web.payments.status.${h.status}` as TextKey), h.actorEmail].filter(Boolean).join(' · ') })),
    }
  }
  if (kind === 'credit') {
    const r = (await admin.returns('approved')).find((x) => x.id === id)
    if (!r) return null
    const prices = !r.pricesHidden
    const lines = r.items.filter((l) => l.decision !== 'rejected')
    return {
      number: r.number, date: r.decidedAt ?? r.createdAt, warning: prices ? undefined : text('hiddenPrices'), blocked: !prices,
      party: [[word('party'), `${r.customerCode} · ${r.customerName}`]],
      refs: [[t('web.orders.number'), r.orderNumber], [t('web.orders.warehouse'), r.warehouseName], [text('approvedBy'), r.decidedByEmail]],
      heads: ['code', 'product', 'unit', 'quantity', 'reason', 'unitPrice', 'total'].map(word),
      rows: lines.map((l) => [l.productCode, l.productName, unitLabel(l.unit), number(l.quantity), t(`web.returns.reason.${l.reason}` as TextKey), prices ? number(l.unitPrice) : null, prices ? number(l.lineTotal) : null]),
      totals: prices ? [[word('total'), amount(r.total, r.currency)]] : [], note: r.note, signs: ['financeSign', 'receiverSign'],
      steps: [{ at: r.createdAt, text: [t('web.returns.status.requested'), r.createdByEmail].filter(Boolean).join(' · ') }, ...(r.decidedAt ? [{ at: r.decidedAt, text: [t('web.returns.status.approved'), r.decidedByEmail].filter(Boolean).join(' · ') }] : [])],
    }
  }
  if (kind === 'statement') {
    const [statement, balance] = await Promise.all([admin.customerStatement(id), admin.customerBalance(id)])
    return {
      number: customer?.code ?? '', date: new Date().toISOString(), party: [[word('party'), customer ? `${customer.code} · ${customer.name}` : ''], [word('phone'), customer?.phone]], refs: [],
      heads: [word('date'), word('type'), word('note'), word('total'), word('balance')],
      rows: statement.lines.map((l) => [at(l.at), t(`web.statement.kind.${l.kind}` as TextKey), l.note ?? '', amount(l.amount, l.currency), amount(l.running, l.currency)]),
      totals: balance.items.map((b) => [`${word('balance')} · ${t(b.balance > 0 ? 'web.c360.owes' : b.balance < 0 ? 'web.c360.inCredit' : 'web.c360.balanceClear')}`, amount(Math.abs(b.balance), b.currency)]),
      signs: ['financeSign', 'customerSign'], steps: [],
    }
  }
  return null
}

const frames: Record<Kind, string[]> = {
  invoice: ['code', 'product', 'unit', 'quantity', 'bonus', 'unitPrice', 'total', 'batch', 'expiry'], delivery: ['code', 'product', 'unit', 'quantity', 'bonus', 'batch', 'expiry'],
  purchase: ['code', 'product', 'unit', 'ordered', 'received', 'unitCost', 'total', 'batch', 'expiry'], voucher: ['description', 'type', 'receipt', 'total'], statement: ['date', 'type', 'note', 'total', 'balance'], credit: ['code', 'product', 'unit', 'quantity', 'reason', 'unitPrice', 'total'],
}

/** The A4 sheet. Printed white in every theme; the rest of the page is not printed. */
function Paper({ kind, company, sheet }: { kind: Kind; company: Company; sheet: Sheet | null }) {
  const facts = (items: [string, ReactNode][]) => items.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt className="inline text-slate-600">{label}: </dt><dd className="inline font-medium"><bdi>{value}</bdi></dd></div>)
  const heads = sheet?.heads ?? frames[kind].map(word)
  return (
    <article className="paper panel min-w-0 space-y-6 p-5 sm:p-8" aria-label={text('sheet')}>
      <header className="flex flex-wrap items-start justify-between gap-6 border-b pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-hero text-hero-ink [--logo-dot:var(--color-hero)]"><Logo /></span>
          <div className="min-w-0"><p className="text-lg font-bold"><bdi>{company.name ?? company.code}</bdi></p>{company.phone && <p className="text-sm text-slate-600"><bdi dir="ltr">{company.phone}</bdi></p>}</div>
        </div>
        <div className="flex items-center gap-4">
          <div>
            <h3 className="text-lg font-bold text-brand-700">{text(kind)}</h3>
            <p className="font-semibold"><bdi>{sheet?.number ?? t('web.reports.noValue')}</bdi></p>
            {sheet?.date && <p className="text-xs text-slate-600">{at(sheet.date)}</p>}
          </div>
          {sheet && !sheet.blocked && <Qr value={`${company.code}|${kind}|${sheet.number}`} />}
        </div>
      </header>
      {sheet
        ? <dl className="tile grid gap-4 text-sm sm:grid-cols-2"><div className="space-y-1">{facts(sheet.party)}</div><div className="space-y-1">{facts(sheet.refs)}</div></dl>
        : <p className="tile text-sm text-slate-600">{text(kind === 'purchase' ? 'purchaseSoon' : 'chooseFirst')}</p>}
      <div className="table-scroll">
        <table className="w-full text-sm">
          <thead><tr><th>#</th>{heads.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {sheet?.rows.map((row, i) => <tr key={i}><td>{i + 1}</td>{row.map((cell, j) => <td key={j}>{cell === null ? t('web.reports.noValue') : cell}</td>)}</tr>)}
            {!sheet?.rows.length && <tr><td colSpan={heads.length + 1} className="py-8 text-center! font-normal!">{t('web.reports.noValue')}</td></tr>}
          </tbody>
        </table>
      </div>
      {sheet && sheet.totals.length > 0 && <dl className="tile ms-auto w-full max-w-sm space-y-2">{sheet.totals.map(([label, value], i) => <div key={label + i} className={`flex justify-between gap-4 ${i === sheet.totals.length - 1 ? 'border-t pt-2 text-lg font-bold' : 'text-sm'}`}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {sheet?.note && <p className="text-sm"><span className="text-slate-600">{word('note')}: </span>{sheet.note}</p>}
      <footer className="flex flex-wrap gap-8 pt-10 text-sm text-slate-600">{(sheet?.signs ?? ['financeSign', 'receiverSign']).map((s) => <div key={s} className="min-w-36 flex-1 border-t pt-2">{text(s)}</div>)}</footer>
    </article>
  )
}

function Qr({ value }: { value: string }) {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const n = qr.getModuleCount()
  const cells = Array.from({ length: n * n }, (_, i) => [i % n, Math.floor(i / n)] as const).filter(([x, y]) => qr.isDark(y, x))
  return <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className="size-16 shrink-0 rounded-sm" role="img" aria-label={text('qr')}><rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" /><path d={cells.map(([x, y]) => `M${x} ${y}h1v1h-1z`).join('')} fill="#000" /></svg>
}
