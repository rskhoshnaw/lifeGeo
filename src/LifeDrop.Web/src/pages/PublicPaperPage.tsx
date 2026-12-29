import { useCallback, type ReactNode } from 'react'
import { CircleCheck, CircleX, Clock, Printer } from 'lucide-react'
import type { ApiClient } from '../api/client.ts'
import { openPublic, type DocumentFacts, type OpenedPaper, type PaperKind } from '../api/admin.ts'
import { Credit } from '../components/Credit.tsx'
import { DocumentSheet } from '../components/DocumentSheet.tsx'
import { LanguagePicker } from '../components/I18n.tsx'
import { money } from '../components/money.ts'
import { fromSent } from '../components/papers.ts'
import { printDocument } from '../components/printDocument.ts'
import { ThemePicker } from '../components/ThemePicker.tsx'
import { LoadFailed, Skeleton } from '../components/states.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

export const paperNames: Record<PaperKind, TextKey> = {
  invoice: 'web.statement.kind.invoice', delivery: 'web.soon.docDelivery', payment: 'web.soon.docPayment', statement: 'web.statement.title', credit: 'web.soon.docCredit',
  order: 'web.soon.po', receipt: 'web.buy.returnFrom', supplierPayment: 'web.doc.supplierPayment', supplierStatement: 'web.doc.supplierStatement', debit: 'web.doc.debitNote', journal: 'web.doc.journal',
}
const marks = { valid: [CircleCheck, 'text-emerald-800'], waiting: [Clock, 'text-amber-800'], cancelled: [CircleX, 'text-red-700'] } as const

/** What opens without signing in (plan step 5.171): the check of a paper by its QR code, or one paper that was sent. */
export function PublicPaperPage({ api, page, token }: { api: ApiClient; page: 'check' | 'paper'; token: string }) {
  return (
    <div className="min-h-screen">
      <header className="no-print flex flex-wrap items-center justify-end gap-3 px-4 py-3"><LanguagePicker /><ThemePicker /></header>
      <main className="mx-auto max-w-4xl space-y-5 px-4 pb-10">{page === 'check' ? <Check key={token} api={api} token={token} /> : <Sent key={token} api={api} token={token} />}</main>
      <div className="no-print px-4 pb-6"><Credit /></div>
    </div>
  )
}

function Answer<T>({ load, gone, children }: { load: { data: { value: T | null } | null; error: string | null; reload: () => void }; gone: TextKey; children: (value: T) => ReactNode }) {
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!load.data) return <Skeleton rows={5} />
  return load.data.value ? children(load.data.value) : <p role="alert" className="panel p-8 text-center">{t(gone)}</p>
}

function Check({ api, token }: { api: ApiClient; token: string }) {
  const load = useLoad(useCallback(async () => ({ value: await openPublic<DocumentFacts>(api, '/public/document-check', token) }), [api, token]))
  return <Answer load={load} gone="web.paper.unknown">{(f) => <Facts of={f} />}</Answer>
}

function Facts({ of: f }: { of: DocumentFacts }) {
  const [Icon, tone] = marks[f.state]
  return (
    <article className="panel space-y-5 p-6" aria-label={t('web.paper.checkTitle')}>
      <div className={`flex items-center gap-3 ${tone}`}><Icon className="size-9 shrink-0" aria-hidden="true" /><h1 className="text-xl font-bold">{t(`web.paper.check.${f.state}`)}</h1></div>
      <dl className="grid gap-4 sm:grid-cols-2">
        {([['web.paper.company', f.company], ['web.soon.document', t(paperNames[f.kind])], ['web.payments.number', <bdi key="n" dir="ltr">{f.number}</bdi>], ['web.payments.date', <bdi key="d" dir="ltr">{f.date}</bdi>],
          ...(f.amount !== null && f.currency ? [['web.payments.amount', money(f.amount, f.currency)]] : [])] as [TextKey, ReactNode][]).map(([label, value]) => <div key={label}><dt className="text-sm text-slate-600">{t(label)}</dt><dd className="text-lg font-semibold">{value}</dd></div>)}
      </dl>
      <p className="text-sm text-slate-600">{t('web.paper.checkHint')}</p>
    </article>
  )
}

function Sent({ api, token }: { api: ApiClient; token: string }) {
  const load = useLoad(useCallback(async () => ({ value: await openPublic<OpenedPaper>(api, '/public/shared-paper', token) }), [api, token]))
  return (
    <Answer load={load} gone="web.paper.linkOver">{(p) => (
      <>
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          {p.now ? <p className={`font-medium ${marks[p.now.state][1]}`}>{t(`web.paper.check.${p.now.state}`)}</p> : <span />}
          <button type="button" className="tool-button bg-brand-700" onClick={printDocument}><Printer className="size-4" aria-hidden="true" />{t('web.wholesaler.print')}</button>
        </div>
        <section><DocumentSheet doc={fromSent(p.paper)} company={p.company} letter={p.letterhead} check={null} /></section>
      </>
    )}</Answer>
  )
}
