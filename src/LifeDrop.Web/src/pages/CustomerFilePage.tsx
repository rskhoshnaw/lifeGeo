import { Status } from '../components/PageHead.tsx'
import { useCallback, useState, type ReactNode } from 'react'
import { Banknote, CalendarClock, ChevronLeft, Gift, ListChecks, MapPin, Pencil, Phone, ShoppingCart, Undo2, type LucideIcon } from 'lucide-react'
import { AdminApi, can, Permissions, type Customer, type Me } from '../api/admin.ts'
import { ApprovalBadge, Avatar, BalanceLines, PriorityBadge } from '../components/customerParts.tsx'
import { clock, day, lastVisit, money, newestOrders, placeText, shortLines, times, typeLabel, when } from '../components/customerText.ts'
import { CustomerPosition } from '../components/CustomerPosition.tsx'
import { FormModal } from '../components/Modal.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { WhatsAppButton } from '../components/WhatsAppButton.tsx'
import { useLoad } from '../components/useLoad.ts'
import { CustomerDetailsEditor } from '../components/CustomerDetailsEditor.tsx'
import { CustomerProfileEditor } from '../components/CustomerProfileEditor.tsx'
import { CustomerStatement } from '../components/CustomerStatement.tsx'
import { VisitWindowsEditor } from '../components/VisitWindowsEditor.tsx'
import { NewFollowUp } from './FollowUpsPage.tsx'
import { NewOrderForm } from './OrdersPage.tsx'
import { RecordForm } from './PaymentsPage.tsx'
import { NewSample } from './SamplesPage.tsx'
import { NewReturnForm, ReturnLinesTable, ReturnPhotos } from './ReturnsPage.tsx'
import { t, type TextKey } from '../i18n.ts'
import { CreditTerms, useCredit } from '../components/CustomerCredit.tsx'
import { unitLabel } from './productView.ts'

// The address of a customer's file; it opens in its own tab (owner request 2026-11-26) and works after a reload because it lives in the address bar.
export const customerFileHash = (id: string) => `#/customer/${id}`
export const customerIdFromHash = (hash: string): string | null => /^#\/customer\/([0-9a-fA-F-]{36})$/.exec(hash)?.[1] ?? null

// A section whose data may be refused for this reader (403/404 of that list only): it says so instead of breaking the page.
function Section({ title, error, children }: { title: string; error: string | null; children: ReactNode }) {
  return (
    <section className="panel min-w-0 space-y-3 p-5">
      <h3 className="text-lg font-semibold">{title}</h3>
      {error ? <p className="text-sm text-slate-500">{t('web.c360.noAccess')}</p> : children}
    </section>
  )
}

const none = () => <p className="text-sm text-slate-500">{t('web.history.none')}</p>

type Panel = 'order' | 'payment' | 'sample' | 'return' | 'followup' | 'profile' | 'hours'

// One customer's whole file (design guide, record detail): who it is and what can be done on top, four numbers, then one tab per kind of record. The first tab sums up the others.
// A short form opens in a pop-up, the long edit form as a page in place of the file (owner decision 2026-12-28).
export function CustomerFilePage({ admin, customerId, me, onBack }: { admin: AdminApi; customerId: string; me: Me; onBack?: () => void }) {
  const customer = useLoad(useCallback(() => admin.customer(customerId), [admin, customerId]))
  const history = useLoad(useCallback(() => admin.customerHistory(customerId), [admin, customerId]))
  const payments = useLoad(useCallback(() => admin.customerPayments(customerId), [admin, customerId]))
  const balance = useLoad(useCallback(() => admin.customerBalance(customerId), [admin, customerId]))
  const [creditVersion, setCreditVersion] = useState(0)
  const credit = useCredit(admin, customerId, creditVersion)
  const samples = useLoad(useCallback(() => admin.customerSamples(customerId), [admin, customerId]))
  const followUps = useLoad(useCallback(() => admin.customerFollowUps(customerId), [admin, customerId]))
  const returns = useLoad(useCallback(() => admin.returns('', customerId), [admin, customerId]))
  const [tab, setTab] = useState('overview')
  const [panel, setPanel] = useState<Panel | null>(null)
  const [editing, setEditing] = useState(false)
  const [version, setVersion] = useState(0)
  const [done, setDone] = useState<string | null>(null)
  const manageFollowUps = can(me, ...Permissions.manageFollowUps)
  const users = useLoad(useCallback(() => (manageFollowUps ? admin.users().catch(() => []) : Promise.resolve([])), [admin, manageFollowUps]))
  const editable = can(me, ...Permissions.editCustomers)
  const canMove = can(me, ...Permissions.moveCustomers)
  const actions: { id: Panel; label: string; icon: LucideIcon; allowed: boolean }[] = [
    { id: 'order', label: t('web.c360.newOrder'), icon: ShoppingCart, allowed: can(me, 'orders.create') },
    { id: 'payment', label: t('web.c360.newPayment'), icon: Banknote, allowed: can(me, 'payments.record') },
    { id: 'return', label: t('web.c360.newReturn'), icon: Undo2, allowed: can(me, ...Permissions.createReturns) },
    { id: 'followup', label: t('web.c360.newFollowUp'), icon: ListChecks, allowed: can(me, ...Permissions.createFollowUps) },
    { id: 'sample', label: t('web.c360.newSample'), icon: Gift, allowed: can(me, 'samples.record') },
    { id: 'profile', label: t('web.customers.profile'), icon: Phone, allowed: editable },
    { id: 'hours', label: t('web.customers.visitHours'), icon: CalendarClock, allowed: editable },
  ]
  // What a form changed shows in its list at once.
  const refresh = (message?: string) => {
    setDone(message ?? t('web.c360.saved'))
    setPanel(null)
    setEditing(false)
    setVersion((v) => v + 1)
    setCreditVersion((v) => v + 1)
    customer.reload()
    history.reload()
    payments.reload()
    balance.reload()
    samples.reload()
    followUps.reload()
    returns.reload()
  }

  if (customer.error) return <p role="alert" className="p-6 text-sm text-red-700">{t('web.c360.notFound')}</p>
  const c = customer.data
  if (!c) return <p className="p-6 text-sm text-slate-500">…</p>
  if (editing) return <div className="p-4 lg:px-6"><CustomerDetailsEditor admin={admin} customer={c} canMove={canMove} onClose={() => setEditing(false)} onSaved={() => refresh()} /></div>
  const orders = newestOrders(history.data?.orders)
  const visit = lastVisit(history.data?.visits)
  const open = (followUps.data ?? []).filter((f) => f.status === 'pending' || f.status === 'in_progress')
  const overdue = open.filter((f) => f.isOverdue).length
  const recentPayments = [...(payments.data ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5)
  const count = (list: unknown[] | null | undefined) => list?.length || null
  const place = placeText(c)
  const formTitle = `${actions.find((a) => a.id === panel)?.label ?? ''} · ${c.name}`
  return (
    <div className="dash space-y-5 p-4 lg:px-6">
      <div className="space-y-3">
        {onBack && <button type="button" className="flex items-center gap-1 text-sm text-slate-600 hover:underline" onClick={onBack}><ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />{t('web.tab.customers')}</button>}
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={c.name} large />
          <div className="min-w-0 flex-1 basis-72">
            <h2 className="text-2xl font-bold" aria-label={t('web.c360.title', { customer: `${c.name} (${c.code})` })}><bdi>{c.name}</bdi></h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
              <span><bdi>{c.code}</bdi> · {typeLabel(c.type)}</span>
              <ApprovalBadge status={c.approvalStatus} />
              <PriorityBadge priority={c.priority} />
              {place && <span className="flex items-center gap-1"><MapPin className="size-4" aria-hidden="true" />{place}</span>}
              {c.phone && <span className="flex items-center gap-1"><Phone className="size-4" aria-hidden="true" /><bdi dir="ltr">{c.phone}</bdi><WhatsAppButton phone={c.phone} who={c.name} /></span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm" role="toolbar" aria-label={t('web.c360.actions')}>
          {actions.filter((a) => a.allowed).map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" className={`tool-button ${id === 'order' ? 'bg-brand-700' : ''}`} onClick={() => { setDone(null); setPanel(id) }}><Icon className="size-4" aria-hidden="true" />{label}</button>
          ))}
          {editable && <button type="button" className="tool-button" onClick={() => { setDone(null); setEditing(true) }}><Pencil className="size-4" aria-hidden="true" />{t('web.customers.edit')}</button>}
        </div>
      </div>
      {done && <p role="status" className="tile text-sm text-green-800">{done}</p>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Fact label={t('web.payments.balance')} error={balance.error} onOpen={() => setTab('payments')}>{balance.data ? <BalanceLines items={balance.data.items} /> : '…'}</Fact>
        <Fact label={t('web.c360.lastOrder')} error={history.error} onOpen={() => setTab('orders')} note={orders[0] && <><bdi>{orders[0].number}</bdi>{orders[0].pricesHidden ? '' : <> · <bdi>{money(orders[0].total)} {orders[0].currency}</bdi></>}</>}>
          {!history.data ? '…' : orders[0] ? day(orders[0].createdAt) : '—'}
        </Fact>
        <Fact label={t('web.c360.lastVisit')} error={history.error} onOpen={() => setTab('visits')} note={visit?.outcome ? t(`app.outcome.${visit.outcome}` as TextKey) : visit?.userEmail}>{!history.data ? '…' : visit?.date ?? '—'}</Fact>
        <Fact label={t('web.c360.openFollowUps')} error={followUps.error} onOpen={() => setTab('followups')} note={overdue > 0 && <span className="text-red-700">{t('web.c360.overdueCount', { count: overdue })}</span>}>{followUps.data ? open.length : '…'}</Fact>
      </div>

      {panel === 'order' && <FormModal title={formTitle} wide onClose={() => setPanel(null)}><NewOrderForm admin={admin} fixedCustomer={c} onPlaced={(message) => refresh(message)} /></FormModal>}
      {panel === 'payment' && <FormModal title={formTitle} wide onClose={() => setPanel(null)}><RecordForm admin={admin} fixedCustomer={c} canRefund={can(me, ...Permissions.managePayments)} onSaved={(message) => refresh(message)} /></FormModal>}
      {panel === 'return' && <FormModal title={formTitle} wide onClose={() => setPanel(null)}><NewReturnForm admin={admin} fixedCustomer={c} onSent={(message) => refresh(message)} /></FormModal>}
      {panel === 'sample' && <FormModal title={formTitle} wide onClose={() => setPanel(null)}><NewSample admin={admin} fixedCustomer={c} onRecorded={() => refresh()} /></FormModal>}
      {panel === 'followup' && <FormModal title={formTitle} wide onClose={() => setPanel(null)}><NewFollowUp admin={admin} fixedCustomer={c} manage={manageFollowUps} users={users.data ?? []} onCreated={() => refresh()} /></FormModal>}
      {panel === 'profile' && <FormModal title={formTitle} wide onClose={() => { setPanel(null); customer.reload() }}><CustomerProfileEditor admin={admin} customer={c} canEdit onClose={() => { setPanel(null); customer.reload() }} /></FormModal>}
      {panel === 'hours' && <FormModal title={formTitle} wide onClose={() => setPanel(null)}><VisitWindowsEditor admin={admin} customer={c} canEdit onClose={() => setPanel(null)} /></FormModal>}

      <Tabs name="customer-file" label={t('web.c360.title', { customer: c.name })} value={tab} onChange={setTab} items={[
        { id: 'overview', label: t('web.c360.overview') },
        { id: 'orders', label: t('web.tab.orders'), count: count(history.data?.orders) },
        { id: 'payments', label: t('web.c360.account'), count: count(payments.data) },
        { id: 'visits', label: t('web.history.visits'), count: count(history.data?.visits) },
        { id: 'returns', label: t('web.c360.returns'), count: count(returns.data) },
        { id: 'followups', label: t('web.followups.title'), count: count(followUps.data) },
        { id: 'samples', label: t('web.samples.title'), count: count(samples.data) },
      ]} />

      <TabPanel name="customer-file" id="overview" active={tab === 'overview'} className="grid gap-5 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-7">
          <Section title={t('web.c360.recentOrders')} error={history.error}>
            {history.data?.orders === null && <p className="text-sm text-slate-500">{t('web.history.ordersHidden')}</p>}
            {history.data?.orders?.length === 0 && none()}
            <ul className="space-y-2 text-sm">
              {orders.slice(0, 5).map((o) => (
                <li key={o.id} className="tile flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold"><bdi>{o.number}</bdi> <span className="text-xs font-normal text-slate-600">{when(o.createdAt)}</span></div>
                    <div className="truncate text-xs text-slate-600">{o.lines.map((l) => times(l.productName, l.quantity)).join('، ')}</div>
                  </div>
                  <div className="shrink-0 text-end">
                    <bdi className="font-semibold">{o.pricesHidden ? '—' : `${money(o.total)} ${o.currency}`}</bdi>
                    <div className="text-xs text-slate-600">{t(`web.orders.status.${o.status}` as TextKey)}</div>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
          <Section title={t('web.c360.recentPayments')} error={payments.error}>
            {payments.data?.length === 0 && none()}
            <ul className="space-y-2 text-sm">
              {recentPayments.map((p) => (
                <li key={p.id} className="tile flex items-center justify-between gap-3">
                  <div><span className="font-semibold"><bdi>{p.number}</bdi></span> <span className="text-xs text-slate-600">{when(p.createdAt)} · {t(`web.payments.method.${p.method}` as TextKey)}</span></div>
                  <div className="text-end"><bdi className="font-semibold">{p.direction === 'out' ? '−' : ''}{money(p.amount)} {p.currency}</bdi><div className="text-xs text-slate-600">{t(`web.payments.status.${p.status}` as TextKey)}</div></div>
                </li>
              ))}
            </ul>
          </Section>
        </div>
        <div className="min-w-0 space-y-5 lg:col-span-5">
          {credit.data && <Section title={t('web.credit.title')} error={null}><CreditTerms admin={admin} customerId={c.id} credit={credit.data} mayChange={can(me, ...Permissions.manageFinance)} onChanged={() => setCreditVersion((v) => v + 1)} /></Section>}
          <Info customer={c} />
          <Section title={t('web.customers.locationTitle')} error={null}><CustomerPosition key={version} admin={admin} customerId={c.id} canMove={canMove} /></Section>
        </div>
      </TabPanel>

      <TabPanel name="customer-file" id="visits" active={tab === 'visits'}>
      <Section title={t('web.history.visits')} error={history.error}>
        {history.data && history.data.visits.length === 0 && none()}
        {history.data && history.data.visits.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-1">{t('web.history.date')}</th>
                  <th>{t('web.history.by')}</th>
                  <th>{t('web.history.status')}</th>
                  <th>{t('web.history.checkIn')}</th>
                  <th>{t('web.history.result')}</th>
                </tr>
              </thead>
              <tbody>
                {history.data.visits.map((v) => (
                  <tr key={v.id} className="border-b align-top">
                    <td className="py-1">{v.date}</td>
                    <td>{v.userEmail ?? '—'}</td>
                    <td>{t(`app.status.${v.status}` as TextKey)}</td>
                    <td>{v.checkInAt ? `${clock.format(new Date(v.checkInAt))}${v.checkOutAt ? ` – ${clock.format(new Date(v.checkOutAt))}` : ''}` : '—'}</td>
                    <td>
                      {v.outcome ? <strong>{t(`app.outcome.${v.outcome}` as TextKey)}</strong> : null}
                      {v.note ? ` ${v.note}` : ''}
                      {v.reason ? ` ${v.reason}` : ''}
                      {!v.outcome && !v.note && !v.reason ? '—' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      </TabPanel>

      <TabPanel name="customer-file" id="orders" active={tab === 'orders'}>
      <Section title={t('web.history.orders')} error={history.error}>
        {history.data?.orders === null && <p className="text-sm text-slate-500">{t('web.history.ordersHidden')}</p>}
        {history.data?.orders?.length === 0 && none()}
        {history.data?.orders && history.data.orders.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-1">{t('web.history.number')}</th>
                  <th>{t('web.history.date')}</th>
                  <th>{t('web.history.status')}</th>
                  <th>{t('web.history.products')}</th>
                  <th>{t('web.c360.notDelivered')}</th>
                  <th>{t('web.history.total')}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => {
                  const short = shortLines(o)
                  return (
                    <tr key={o.id} className="border-b align-top">
                      <td className="py-1">{o.number}</td>
                      <td>{when(o.createdAt)}</td>
                      <td><Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status></td>
                      <td>{o.lines.map((l) => times(l.productName, l.quantity)).join('، ')}</td>
                      <td className={short.length ? 'text-red-700' : ''}>{short.length ? short.map((l) => times(l.name, l.missing)).join('، ') : '—'}</td>
                      <td>{o.pricesHidden ? '—' : `${money(o.total)} ${o.currency}`}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      </TabPanel>

      <TabPanel name="customer-file" id="payments" active={tab === 'payments'}>
      <Section title={t('web.payments.title')} error={payments.error}>
        {balance.data && balance.data.items.length > 0 && (
          <ul className="flex flex-wrap gap-4 text-sm">
            {balance.data.items.map((b) => (
              <li key={b.currency} className="tile">
                <div className="font-semibold">{b.currency}: {t('web.payments.balance')} {money(b.balance)}</div>
                <div className="text-slate-600">{t('web.payments.delivered')} {money(b.delivered)} · {(b.returned ?? 0) > 0 ? `${t('web.c360.returned')} ${money(b.returned ?? 0)} · ` : ''}{(b.refunded ?? 0) > 0 ? `${t('web.payments.refundMark')} ${money(b.refunded ?? 0)} · ` : ''}{t('web.payments.confirmedTotal')} {money(b.confirmed)} · {t('web.payments.collectedTotal')} {money(b.collected)}</div>
              </li>
            ))}
          </ul>
        )}
        <CustomerStatement admin={admin} customerId={customerId} />
        {payments.data && payments.data.length === 0 && none()}
        {payments.data && payments.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-1">{t('web.payments.number')}</th>
                  <th>{t('web.payments.date')}</th>
                  <th>{t('web.payments.method')}</th>
                  <th>{t('web.payments.amount')}</th>
                  <th>{t('web.payments.status')}</th>
                  <th>{t('web.payments.receivedBy')}</th>
                </tr>
              </thead>
              <tbody>
                {payments.data.map((p) => (
                  <tr key={p.id} className="border-b">
                    <td className="py-1">{p.number}</td>
                    <td>{when(p.createdAt)}</td>
                    <td>{t(`web.payments.method.${p.method}` as TextKey)}</td>
                    <td>{money(p.amount)} {p.currency}</td>
                    <td><Status value={p.status}>{t(`web.payments.status.${p.status}` as TextKey)}</Status></td>
                    <td>{p.receivedByEmail ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      </TabPanel>

      <TabPanel name="customer-file" id="returns" active={tab === 'returns'}>
      <Section title={t('web.c360.returns')} error={returns.error}>
        {returns.data && returns.data.length === 0 && none()}
        {returns.data?.map((r) => (
          <div key={r.id} className="space-y-1 rounded border p-2 text-sm">
            <div className="flex flex-wrap items-center justify-center gap-3">
              <strong>{r.number}</strong>
              <span>{when(r.createdAt)}</span>
              <span>{t(`web.returns.status.${r.status}` as TextKey)}</span>
              <span>{r.pricesHidden ? '—' : `${money(r.total)} ${r.currency}`}</span>
            </div>
            <ReturnLinesTable r={r} />
            <ReturnPhotos admin={admin} r={r} />
          </div>
        ))}
      </Section>
      </TabPanel>

      <TabPanel name="customer-file" id="samples" active={tab === 'samples'}>
      <Section title={t('web.samples.title')} error={samples.error}>
        {samples.data && samples.data.length === 0 && none()}
        {samples.data && samples.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-1">{t('web.samples.date')}</th>
                  <th>{t('web.samples.product')}</th>
                  <th>{t('web.samples.quantity')}</th>
                  <th>{t('web.samples.recipient')}</th>
                  <th>{t('web.samples.by')}</th>
                  <th>{t('web.samples.status')}</th>
                </tr>
              </thead>
              <tbody>
                {samples.data.map((s) => (
                  <tr key={s.id} className="border-b">
                    <td className="py-1">{when(s.createdAt)}</td>
                    <td>{s.productName}</td>
                    <td>{money(s.quantity)} {unitLabel(s.unit)}</td>
                    <td>{s.recipientName ?? '—'}</td>
                    <td>{s.distributedByEmail ?? '—'}</td>
                    <td><Status value={s.status}>{t(`web.samples.status.${s.status}` as TextKey)}</Status></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      </TabPanel>

      <TabPanel name="customer-file" id="followups" active={tab === 'followups'}>
      <Section title={t('web.followups.title')} error={followUps.error}>
        {followUps.data && followUps.data.length === 0 && none()}
        {followUps.data && followUps.data.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-sm">
              <thead>
                <tr className="border-b">
                  <th className="py-1">{t('web.followups.subject')}</th>
                  <th>{t('web.followups.due')}</th>
                  <th>{t('web.followups.assignee')}</th>
                  <th>{t('web.followups.status')}</th>
                </tr>
              </thead>
              <tbody>
                {followUps.data.map((f) => (
                  <tr key={f.id} className="border-b">
                    <td className="py-1">{f.subject}{f.resultNote ? ` — ${f.resultNote}` : ''}</td>
                    <td>{f.dueDate}{f.isOverdue ? ` · ${t('web.followups.overdue')}` : ''}</td>
                    <td>{f.assigneeEmail ?? '—'}</td>
                    <td>{t(`web.followups.status.${f.status === 'in_progress' ? 'pending' : f.status}` as TextKey)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      </TabPanel>
    </div>
  )
}

// One number of the summary row; it opens the tab it comes from.
function Fact({ label, note, error, onOpen, children }: { label: string; note?: ReactNode; error: string | null; onOpen: () => void; children: ReactNode }) {
  return (
    <button type="button" className="panel kpi-card" onClick={onOpen}>
      <span className="text-sm text-slate-600">{label}</span>
      <span className="text-xl font-bold">{error ? '—' : children}</span>
      <span className="mt-auto text-xs text-slate-600">{error ? t('web.c360.noAccess') : note}</span>
    </button>
  )
}

// The details entered for the customer.
function Info({ customer: c }: { customer: Customer }) {
  const place = placeText(c)
  const yesNo = (v: boolean | null | undefined) => (v === null || v === undefined ? null : t(v ? 'web.customers.yes' : 'web.customers.no'))
  const rows: [string, ReactNode][] = [
    [t('web.customers.code'), c.code],
    [t('web.customers.type'), typeLabel(c.type)],
    [t('web.customers.phone'), c.phone],
    [t('web.customers.phone2'), c.phone2 && <><bdi dir="ltr">{c.phone2}</bdi><WhatsAppButton phone={c.phone2} who={c.name} /></>],
    [t('web.customers.contactName'), c.contactName],
    [t('web.customers.address'), c.address],
    [t('web.customers.place'), place || null],
    [t('web.customers.clinic'), c.clinicName],
    [t('web.customers.specialty'), c.specialty ? t(`specialty.${c.specialty}` as TextKey) : null],
    [t('web.customers.class'), c.customerClass],
    [t('web.customers.dealer'), yesNo(c.dealer)],
    [t('web.customers.cooperates'), yesNo(c.cooperates)],
    [t('web.customers.owner'), c.ownerEmail],
    [t('web.customers.addedBy'), c.createdByEmail],
    [t('web.customers.addedOn'), when(c.createdAt)],
    [t('web.customers.notes'), c.notes],
  ]
  return (
    <section className="panel p-5">
      <h3 className="mb-3 text-lg font-semibold">{t('web.c360.info')}</h3>
      <dl className="divide-y text-sm">
        {rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([label, value]) => (
          <div key={label} className="flex gap-3 py-2">
            <dt className="w-2/5 shrink-0 text-slate-600">{label}</dt>
            <dd className="min-w-0 whitespace-pre-wrap break-words"><bdi>{value}</bdi></dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export const canOpenCustomerFile = (me: Me | null) => can(me, ...Permissions.customers)
