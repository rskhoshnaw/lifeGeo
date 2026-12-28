import { Check, Construction, FileText, LayoutGrid, Lock, Workflow } from 'lucide-react'
import { Badge } from '../components/Badge.tsx'
import { KpiCard } from '../components/KpiCard.tsx'
import { groups, iconFor, placement, planned } from '../components/nav.ts'
import { Card, PageHead } from '../components/PageHead.tsx'
import { PlannedTag } from '../components/Planned.tsx'
import { t, type TextKey } from '../i18n.ts'

interface Step { label: TextKey; page: string; works: boolean }
const step = (label: TextKey, page: string, works = true): Step => ({ label, page, works })

// The three flows of the design guide (1.4), step by step. `works` is what the server does today (docs/PLANNED-FEATURES.md); change it together with the step.
export const flows: { title: TextKey; steps: Step[] }[] = [
  { title: 'web.overview.flowOrder', steps: [
    step('web.overview.order', 'orders'), step('web.overview.creditLimit', 'accounting', false), step('web.overview.finalize', 'orders'), step('web.overview.prepare', 'warehouse'), step('web.overview.deliver', 'map'),
    step('web.statement.kind.invoice', 'documents'), step('web.statement.kind.payment', 'payments'), step('web.overview.ledger', 'statements', false),
  ] },
  { title: 'web.overview.flowReturn', steps: [
    step('web.overview.returnRequest', 'returns'), step('web.overview.returnApproval', 'returns'), step('web.overview.returnGoods', 'returns'), step('web.soon.creditNote', 'returns'), step('web.soon.supplierReturns', 'purchasing', false),
  ] },
  { title: 'web.overview.flowPurchase', steps: [
    step('web.shortages.title', 'warehouses'), step('web.soon.docPurchase', 'purchasing', false), step('web.soon.bills', 'purchasing', false), step('web.soon.kind.supplierPayment', 'accounting', false),
  ] },
]
const papers: [TextKey, boolean][] = [
  ['web.statement.kind.invoice', true], ['web.soon.docDelivery', true], ['web.soon.docPayment', true], ['web.statement.title', true], ['web.soon.docCredit', true], ['web.soon.docPurchase', false],
]

// The whole system on one page (design guide 4.30): every page by its menu group, what works and what is still being built, the business flows and the printed papers. Everything here comes from the
// panel itself; no figure of the company is shown.
export function SystemOverviewPage({ pages, onOpen }: { pages: string[]; onOpen: (page: string) => void }) {
  const all = Object.keys(placement)
  const working = all.filter((id) => !planned.has(id))
  const steps = flows.flatMap((f) => f.steps)
  const ofAll = (part: number, whole: number) => <bdi dir="ltr">{part} / {whole}</bdi>
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.tab.systemOverview')} note={t('web.overview.note')} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label={t('web.overview.pages')} icon={LayoutGrid} tone="good" value={ofAll(working.length, all.length)} start={t('web.overview.pagesHint')} />
        <KpiCard label={t('web.soon.tag')} icon={Construction} tone="info" value={all.length - working.length} start={t('web.overview.plannedHint')} />
        <KpiCard label={t('web.overview.flows')} icon={Workflow} tone="brand" value={ofAll(steps.filter((s) => s.works).length, steps.length)} start={t('web.overview.flowsHint')} />
        <KpiCard label={t('web.overview.papers')} icon={FileText} tone="brand" value={ofAll(papers.filter(([, works]) => works).length, papers.length)} start={t('web.overview.papersHint')} />
      </div>
      <div className="table-scroll"><table className="w-full text-start text-sm">
        <thead><tr className="border-b"><th>{t('web.overview.group')}</th><th>{t('web.overview.pages')}</th><th>{t('web.overview.state')}</th></tr></thead>
        <tbody>
          {groups.map((g) => {
            const own = all.filter((id) => placement[id]!.group === g.id)
            const waiting = own.filter((id) => planned.has(id)).length
            return (
              <tr key={g.id} className="border-b align-top">
                <td className="font-semibold whitespace-nowrap"><span className="flex items-center gap-2"><g.icon className="size-5 text-brand-700" strokeWidth={1.75} aria-hidden="true" />{t(g.label)}</span></td>
                <td className="min-w-72"><ul className="flex flex-wrap gap-2">{own.map((id) => <li key={id}><PageChip id={id} open={pages.includes(id)} onOpen={() => onOpen(id)} /></li>)}</ul></td>
                <td className="whitespace-nowrap">{waiting === 0 ? <Badge tone="good">{t('web.overview.works')}</Badge> : <Badge tone="warn">{t('web.overview.waiting', { count: waiting })}</Badge>}</td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <Card title={t('web.overview.flows')} className="lg:col-span-8">
          <div className="space-y-5">
            {flows.map((f) => (
              <div key={f.title}>
                <h4 className="mb-2 text-sm font-semibold">{t(f.title)}</h4>
                <ol className="flex flex-wrap gap-2 text-sm">
                  {f.steps.map((s, i) => (
                    <li key={s.label} className={`flex items-center gap-2 rounded-md border px-3 py-1.5 ${s.works ? '' : 'border-dashed text-slate-600'}`}>
                      <span className="text-xs text-slate-600">{i + 1}</span>{t(s.label)}{s.works ? <Check className="size-4 text-green-800" aria-label={t('web.overview.works')} /> : <PlannedTag />}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </Card>
        <Card title={t('web.overview.papers')} className="lg:col-span-4">
          <ul className="divide-y text-sm">{papers.map(([label, works]) => <li key={label} className="flex items-center justify-between gap-3 py-2.5">{t(label)}{works ? <Badge tone="good">{t('web.overview.works')}</Badge> : <PlannedTag />}</li>)}</ul>
        </Card>
      </div>
    </section>
  )
}

// A page the reader may open is a button; one that the role does not include only has its name.
function PageChip({ id, open, onOpen }: { id: string; open: boolean; onOpen: () => void }) {
  const Icon = iconFor(id)
  const body = <><Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />{t(`web.tab.${id}` as TextKey)}{planned.has(id) && <Construction className="size-3.5 text-amber-800" aria-label={t('web.soon.tag')} />}</>
  return open
    ? <button type="button" className="tool-button" onClick={onOpen}>{body}</button>
    : <span className="flex items-center gap-2 rounded-md bg-slate-100 px-3 py-1.5 text-slate-600">{body}<Lock className="size-3.5" aria-label={t('web.overview.closed')} /></span>
}
