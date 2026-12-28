import { useCallback, useState } from 'react'
import { BadgeCheck, Banknote, Check, CircleX, Clock3, ClipboardCheck, ScrollText, Store, Undo2, Wallet } from 'lucide-react'
import { auditPageSize, can, iraqToday, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { ConfirmApproval } from '../components/ApprovalQueue.tsx'
import { Badge } from '../components/Badge.tsx'
import { sumMoney } from '../components/dashboardData.ts'
import { amount, number, word } from '../components/figures.ts'
import { KpiCard, MoneyValue } from '../components/KpiCard.tsx'
import { Block, SoonHead, SoonTable } from '../components/Planned.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useApprovals, type ApprovalItem } from '../components/useApprovals.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { t, type TextKey } from '../i18n.ts'

const icons = { payments: Banknote, returns: Undo2, customers: Store }
const waiting = { payments: 'web.dash.waitingPayment', returns: 'web.dash.waitingReturn', customers: 'web.dash.waitingCustomer' } as const
const planned = ['purchase', 'supplierPayment', 'voucher', 'discount', 'stock']
const approvedActions = ['payment.confirmed', 'return.approved', 'customer.approved']
const refusedActions = ['payment.voided', 'return.rejected', 'customer.rejected']
const time = iraqTime()

// The approvals page (design guide 4.23). Real: payments, returns and new customers, each with one decision, and the event log. Not built on the server: a chain of
// two levels, money limits, and approvals of purchases, supplier payments, vouchers, discounts and stock corrections.
export function ApprovalsPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState('all')
  const [version, setVersion] = useState(0)
  const [asking, setAsking] = useState<ApprovalItem | null>(null)
  const { load } = useApprovals(admin, me, pages, version)
  const audit = can(me, ...Permissions.audit)
  const log = useLoad(useCallback(async () => {
    void version
    if (!audit) return null
    const today = iraqToday()
    const count = async (actions: string[]) => {
      const lists = await Promise.all(actions.map((action) => admin.auditLogs({ action, fromDate: today, toDate: today })))
      return `${lists.reduce((sum, l) => sum + l.length, 0)}${lists.some((l) => l.length >= auditPageSize) ? '+' : ''}`
    }
    const [approved, refused, last] = await Promise.all([count(approvedActions), count(refusedActions), admin.auditLogs({})])
    return { approved, refused, last: last.slice(0, 8) }
  }, [admin, audit, version]))
  const action = useAction(() => {
    setAsking(null)
    setVersion((v) => v + 1)
  })
  const items = load.data?.items ?? []
  const plus = load.data?.more ? '+' : ''
  const value = sumMoney(items.flatMap((i) => (i.money ? [i.money] : [])))

  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.approvals')} hint={t('web.approvals.hint')} missing={t('web.approvals.missing')} />
      <div className={`grid gap-4 sm:grid-cols-2 ${audit ? 'xl:grid-cols-4' : ''}`}>
        <KpiCard label={t('web.approvals.mine')} icon={ClipboardCheck} tone="brand" error={load.error} value={load.data ? `${number(items.length)}${plus}` : '…'} />
        <KpiCard label={t('web.approvals.value')} icon={Wallet} tone="info" value={load.data ? <><MoneyValue list={value} />{plus}</> : '…'} start={t('web.approvals.valueHint')} />
        {audit && <KpiCard label={t('web.approvals.today')} icon={BadgeCheck} tone="good" error={log.error} value={log.data?.approved ?? '…'} />}
        {audit && <KpiCard label={t('web.approvals.refusedToday')} icon={CircleX} tone="bad" error={log.error} value={log.data?.refused ?? '…'} />}
      </div>
      <Tabs name="approvals" label={t('web.tab.approvals')} value={tab} onChange={setTab} items={[{ id: 'all', label: t('web.approvals.all'), count: load.data ? `${items.length}${plus}` : undefined }, ...planned.map((id) => ({ id, label: t(`web.approvals.kind.${id}` as TextKey) }))]} />
      <div className={audit ? 'grid items-start gap-6 lg:grid-cols-12' : ''}>
        <div className="min-w-0 lg:col-span-8">
          <TabPanel name="approvals" id="all" active={tab === 'all'} className="space-y-4">
            {load.data && items.length === 0 && <p className="panel p-10 text-center text-slate-600">{t('web.dash.nothingWaits')}</p>}
            {items.map((item) => {
              const Icon = icons[item.page]
              return (
                <article key={item.key} className="panel space-y-4 p-5" aria-label={item.title}>
                  <div className="flex flex-wrap items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><Icon className="size-5" strokeWidth={1.75} aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2"><h3><bdi>{item.title}</bdi></h3><Badge tone="warn">{t(waiting[item.page])}</Badge></div>
                      {item.by && <p className="text-sm text-slate-600">{t('web.approvals.by', { user: `\u2068${item.by}\u2069` })}</p>}
                    </div>
                    {item.money && <span className="text-lg font-bold">{amount(item.money.total, item.money.currency)}</span>}
                  </div>
                  <Chain steps={[{ label: `${t('web.approvals.submitted')} · ${time.format(new Date(item.at))}`, done: true }, { label: t('web.approvals.decision'), done: false }]} />
                  <div className="flex flex-wrap justify-end gap-2 text-sm">
                    <button className="tool-button" aria-label={`${t('web.dash.review')}: ${item.title}`} onClick={() => onOpen(item.page)}>{t('web.dash.review')}</button>
                    {item.approve && <button className="tool-button bg-brand-700" aria-label={`${t('web.action.approve')}: ${item.title}`} onClick={() => setAsking(item)}><Check className="size-4" aria-hidden="true" />{t('web.action.approve')}</button>}
                  </div>
                </article>
              )
            })}
          </TabPanel>
          {planned.map((id) => (
            <TabPanel key={id} name="approvals" id={id} active={tab === id} className="space-y-4">
              <Block title={t(`web.approvals.kind.${id}` as TextKey)} hint={t('web.approvals.chainHint')}>
                <div className="space-y-4">
                  <Chain steps={['web.approvals.submitted', 'web.approvals.level1', 'web.approvals.level2'].map((k) => ({ label: t(k as TextKey), done: false }))} />
                  <SoonTable label={t(`web.approvals.kind.${id}` as TextKey)} heads={['number', 'party', 'requestedBy', 'total', 'status'].map(word)} />
                </div>
              </Block>
            </TabPanel>
          ))}
        </div>
        {audit && (
          <div className="min-w-0 lg:col-span-4">
            <Block title={t('web.audit.title')} hint={t('web.approvals.logHint')} end={<ScrollText className="size-5 text-slate-500" strokeWidth={1.75} aria-hidden="true" />}>
              <ol className="space-y-4 text-sm">
                {log.data?.last.map((e) => (
                  <li key={e.id} className="flex gap-3">
                    <span aria-hidden="true" className={`mt-2 size-2 shrink-0 rounded-full ${approvedActions.includes(e.action) ? 'bg-green-700' : refusedActions.includes(e.action) ? 'bg-red-700' : 'bg-slate-400'}`} />
                    <div className="min-w-0">
                      <div className="font-semibold"><bdi dir="ltr">{e.action}</bdi></div>
                      <div className="text-xs text-slate-600"><bdi>{e.actorEmail ?? e.actorId}</bdi> · {time.format(new Date(e.occurredAt))}</div>
                    </div>
                  </li>
                ))}
              </ol>
              {pages.includes('audit') && <button className="mt-5 text-sm text-brand-700 underline underline-offset-4" onClick={() => onOpen('audit')}>{t('web.approvals.wholeLog')}</button>}
            </Block>
          </div>
        )}
      </div>
      {asking && <ConfirmApproval item={asking} busy={action.busy} error={action.error} onClose={() => setAsking(null)} onApprove={() => void action.run(asking.approve!)} />}
    </section>
  )
}

/** The way of one request: what is done and who is next. */
function Chain({ steps }: { steps: { label: string; done: boolean }[] }) {
  return (
    <ol className="flex flex-wrap justify-between gap-x-6 gap-y-2 rounded-lg border bg-slate-50 px-4 py-2.5 text-sm">
      {steps.map((s) => (
        <li key={s.label} className={`flex items-center gap-2 ${s.done ? 'text-green-800' : 'text-slate-600'}`}>
          {s.done ? <Check className="size-4" aria-hidden="true" /> : <Clock3 className="size-4" aria-hidden="true" />}{s.label}
        </li>
      ))}
    </ol>
  )
}
