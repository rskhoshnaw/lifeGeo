import { useCallback, useState } from 'react'
import { Archive, ArchiveRestore, Download, Eye, FileUp, Map as MapIcon, Megaphone, Pencil, SlidersHorizontal, UserPlus, UsersRound } from 'lucide-react'
import { AdminApi, can, errorMessage, Permissions, type CurrencyAmount, type Customer, type CustomerFilters, type Me, type UserSummary } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { DoctorImport } from '../components/DoctorImport.tsx'
import { CustomerProfileEditor } from '../components/CustomerProfileEditor.tsx'
import { CustomerPriorityBar } from '../components/CustomerPriorityBar.tsx'
import { CustomerFilterBar } from '../components/CustomerFilterBar.tsx'
import { LapsedCustomers } from '../components/LapsedCustomers.tsx'
import { CustomerSegments } from '../components/CustomerSegments.tsx'
import { CustomerOwnerBar } from '../components/CustomerOwnerBar.tsx'
import { CustomerDetailsEditor } from '../components/CustomerDetailsEditor.tsx'
import { CustomerHistoryPanel } from '../components/CustomerHistoryPanel.tsx'
import { ApprovalBadge, Avatar, PriorityBadge } from '../components/customerParts.tsx'
import { placeText, typeLabel } from '../components/customerText.ts'
import { CustomerQuickView, type CustomerPanel } from '../components/CustomerQuickView.tsx'
import { FormModal } from '../components/Modal.tsx'
import { SavedViews } from '../components/SavedViews.tsx'
import { downloadCsv as saveRows } from '../lib/downloadCsv.ts'
import { confirmAction } from '../components/ask.tsx'
import { LoadState } from '../components/states.tsx'
import { SelectAll } from '../components/selection.tsx'
import { NewCustomerForm } from '../components/NewCustomerForm.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { WhatsAppButton } from '../components/WhatsAppButton.tsx'
import { VisitWindowsEditor } from '../components/VisitWindowsEditor.tsx'
import { SortTh, useSort } from '../components/sort.tsx'
import { customerFileHash } from './CustomerFilePage.tsx'
import { NewOrderForm } from './OrdersPage.tsx'
import { RecordForm } from './PaymentsPage.tsx'

type View = 'all' | 'pending' | 'lapsed' | 'segments'

// The customers (design guide 4.6): the numbers and the actions on top, then one view at a time. The list stays mounted, so its search, filters and ticks survive a look at another view or an edit.
export function CustomersPage({ admin, me, pages = [], startNew = false, onOpen = () => {} }: { admin: AdminApi; me: Me; pages?: string[]; startNew?: boolean; onOpen?: (id: string) => void }) {
  const [reload, setReload] = useState(0)
  const [view, setView] = useState<View>('all')
  const [dialog, setDialog] = useState<'new' | 'import' | null>(startNew ? 'new' : null)
  const [editing, setEditing] = useState<Customer | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = can(me, ...Permissions.customers)
  const approve = can(me, ...Permissions.approveCustomers)
  const edit = can(me, ...Permissions.editCustomers)
  const orders = read && can(me, 'orders.read')
  const pending = useLoad(useCallback(() => (approve ? admin.customerApprovals() : Promise.resolve([])), [admin, approve]))
  // The classes hold the approved customers of the reader's area without the doctors (at most 2000), so they also give the totals. A failure only leaves the numbers out.
  const classes = useLoad(useCallback(async () => { void reload; return orders ? admin.customerSegments().catch(() => null) : null }, [admin, orders, reload]))
  const lapsed = useLoad(useCallback(() => (orders ? admin.lapsedCustomers(30).catch(() => null) : Promise.resolve(null)), [admin, orders]))
  const active: View = read ? view : 'pending'
  const total = classes.data?.length ?? 0
  const ordered = classes.data?.filter((c) => c.segment !== 'none').length ?? 0
  const waiting = pending.data?.length ?? 0

  // A customer made a moment ago is not in the list yet, so its record is read.
  async function openNew(id: string) {
    setError(null)
    try {
      setEditing(await admin.customer(id))
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  const card = (label: string, value: string, note: string, target: View) => (
    <button className="panel kpi-card" onClick={() => setView(target)}>
      <span className="text-sm text-slate-600">{label}</span>
      <span className="text-2xl font-bold">{value}</span>
      <span className="text-xs text-slate-600">{note}</span>
    </button>
  )

  return (
    <div className="p-4 lg:px-6">
      {editing && (
        <CustomerDetailsEditor
          key={editing.id}
          admin={admin}
          customer={editing}
          canMove={can(me, ...Permissions.moveCustomers)}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setMessage(t('web.c360.savedCustomer', { customer: editing.name }))
            setEditing(null)
            setReload((n) => n + 1)
          }}
        />
      )}
      <section className="dash space-y-5" hidden={editing !== null}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold">{t('web.customers.title')}</h2>
            <p className="mt-1 text-sm text-slate-600">{t('web.customers.subtitle')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {pages.includes('map') && <button className="tool-button" onClick={() => onOpen('map')}><MapIcon className="size-4" aria-hidden="true" />{t('web.tab.map')}</button>}
            {pages.includes('marketing') && <button className="tool-button" onClick={() => onOpen('marketing')}><Megaphone className="size-4" aria-hidden="true" />{t('web.tab.marketing')}</button>}
            {edit && <button className="tool-button" onClick={() => setDialog('import')}><FileUp className="size-4" aria-hidden="true" />{t('web.customerImport.title')}</button>}
            {edit && <button className="tool-button bg-brand-700 text-white" onClick={() => setDialog('new')}><UserPlus className="size-4" aria-hidden="true" />{t('web.customers.add')}</button>}
          </div>
        </div>
        {message && <p role="status" className="tile text-sm text-green-800">{message}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {(classes.data || lapsed.data || (approve && read && pending.data)) && (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {classes.data && card(t('web.customers.kpiTotal'), `${total}${total >= 2000 ? '+' : ''}`, t('web.customers.kpiTotalNote'), 'all')}
            {classes.data && card(t('web.customers.kpiActive'), String(ordered), total > 0 ? `${Math.round((ordered / total) * 100)}%` : '—', 'segments')}
            {lapsed.data && card(t('web.customers.kpiLapsed'), `${lapsed.data.length}${lapsed.data.length >= 100 ? '+' : ''}`, t('web.customers.kpiLapsedNote'), 'lapsed')}
            {approve && read && pending.data && card(t('web.customers.viewPending'), String(waiting), t('web.customers.kpiPendingNote'), 'pending')}
          </div>
        )}
        {read && (approve || orders) && (
          <Tabs name="customers" label={t('web.customers.views')} value={active} onChange={(id) => setView(id as View)} items={[
            { id: 'all', label: t('web.customers.viewAll') },
            ...(approve ? [{ id: 'pending', label: t('web.customers.viewPending'), count: waiting || null }] : []),
            ...(orders ? [{ id: 'lapsed', label: t('web.customers.viewLapsed') }, { id: 'segments', label: t('web.customers.viewClasses') }] : []),
          ]} />
        )}
        {read && (
          <TabPanel name="customers" id="all" active={active === 'all'}>
            <CustomerList admin={admin} me={me} pages={pages} version={reload} onEdit={setEditing} onSaved={setMessage} />
          </TabPanel>
        )}
        {approve && active === 'pending' && <TabPanel name="customers" id="pending" active><PendingCustomers admin={admin} pending={pending} /></TabPanel>}
        {orders && active === 'lapsed' && <TabPanel name="customers" id="lapsed" active><LapsedCustomers admin={admin} /></TabPanel>}
        {orders && active === 'segments' && <TabPanel name="customers" id="segments" active><CustomerSegments admin={admin} canPrioritise={can(me, ...Permissions.planVisits)} /></TabPanel>}
      </section>
      {dialog === 'new' && (
        <FormModal title={t('web.customers.add')} onClose={() => setDialog(null)}>
          <NewCustomerForm admin={admin} onCreated={(id) => { setDialog(null); setReload((n) => n + 1); setMessage(t('web.customers.added')); void openNew(id) }} />
        </FormModal>
      )}
      {dialog === 'import' && (
        <FormModal title={t('web.customerImport.title')} wide onClose={() => setDialog(null)}>
          <DoctorImport admin={admin} onImported={() => setReload((n) => n + 1)} />
        </FormModal>
      )}
    </div>
  )
}

// Customers registered outside the rep's region (decision D11); the server limits the queue to the actor's area.
function PendingCustomers({ admin, pending }: { admin: AdminApi; pending: { data: Customer[] | null; error: string | null; reload: () => void } }) {
  const action = useAction(pending.reload)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [noteError, setNoteError] = useState<string | null>(null)

  function decide(customer: Customer, decision: 'approve' | 'reject') {
    const note = (notes[customer.id] ?? '').trim()
    if (decision === 'reject' && !note) {
      setNoteError(t('web.customers.rejectNeedsNote'))
      return
    }
    setNoteError(null)
    void action.run(() => admin.decideCustomer(customer.id, decision, note))
  }

  const error = noteError ?? action.error ?? pending.error
  return (
    <div className="panel p-5">
      <h3 className="mb-4 text-lg font-semibold">{t('web.customers.pendingTitle')}</h3>
      {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
      {pending.data?.length === 0 && <p className="text-slate-600">{t('web.customers.nothingWaiting')}</p>}
      {pending.data?.map((customer) => (
        <div key={customer.id} className="tile mb-2 flex flex-wrap items-center gap-3 text-sm">
          <Avatar name={customer.name} />
          <span className="min-w-48"><strong className="block"><bdi>{customer.name}</bdi></strong><span className="text-xs text-slate-600"><bdi>{customer.code}</bdi> · {typeLabel(customer.type)}</span></span>
          <input
            aria-label={t('web.customers.noteFor', { code: customer.code })}
            className="flex-1 rounded border px-2 py-1"
            placeholder={t('web.customers.notePlaceholder')}
            value={notes[customer.id] ?? ''}
            onChange={(e) => setNotes({ ...notes, [customer.id]: e.target.value })}
          />
          <button className="bg-brand-700 px-3 py-1 text-white" disabled={action.busy} onClick={() => decide(customer, 'approve')}>
            {t('web.action.approve')}
          </button>
          <button className="rounded border px-2 py-1 text-red-700" disabled={action.busy} onClick={() => decide(customer, 'reject')}>
            {t('web.action.reject')}
          </button>
        </div>
      ))}
    </div>
  )
}

const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'short' })

// The list as a CSV file (UTF-8 with a mark, so Excel reads Kurdish and Arabic names); it holds the rows that are loaded.
const downloadCsv = (rows: Customer[]) => saveRows('customers.csv', [['code', 'name', 'type', 'phone', 'owner', 'added_by', 'added_on', 'location'],
  ...rows.map((c) => [c.code, c.name, c.type, c.phone, c.ownerEmail, c.createdByEmail, day.format(new Date(c.createdAt)), c.status])])

// Money per currency, never added up. A balance above zero is what the customer owes.
function Amounts({ list, owes = false }: { list: CurrencyAmount[] | null | undefined; owes?: boolean }) {
  if (!list?.length) return <>—</>
  return <>{list.map((x) => <div key={x.currency} className={`whitespace-nowrap ${owes && x.amount > 0 ? 'text-red-700' : ''}`}><bdi dir="ltr">{x.amount.toLocaleString('en-US', { maximumFractionDigits: 3 })} {x.currency}</bdi></div>)}</>
}

function CustomerList({ admin, me, pages, version, onEdit, onSaved }: { admin: AdminApi; me: Me; pages: string[]; version: number; onEdit: (customer: Customer) => void; onSaved: (message: string) => void }) {
  const canEdit = can(me, ...Permissions.editCustomers)
  const canArchive = can(me, ...Permissions.approveCustomers)
  const canPrioritise = can(me, ...Permissions.planVisits)
  const canAssign = can(me, ...Permissions.approveCustomers)
  const [archived, setArchived] = useState(false)
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<CustomerFilters>({})
  const term = search.trim().length >= 2 ? search.trim() : ''
  const [showFilters, setShowFilters] = useState(true)   // open from the start: managers search by city, owner, type and more (owner request 2026-11-25)
  const [bulk, setBulk] = useState(false)
  const activeFilters = Object.values(filters).filter(Boolean).length
  const users = useLoad(useCallback(() => admin.users().catch(() => [] as UserSummary[]), [admin]))
  const load = useCallback(() => { void version; return admin.customers(undefined, archived, term, filters) }, [admin, archived, term, filters, version])
  const first = useLoad(load)
  const money = can(me, ...Permissions.payments)
  // The pages after the first belong to the list they were read for: another filter, search or reload starts again.
  const [next, setNext] = useState<{ of: Customer[] | null; rows: Customer[]; done: boolean }>({ of: null, rows: [], done: false })
  const more = next.of === first.data ? next : { rows: [], done: false }
  const [error, setError] = useState<string | null>(null)
  const [quick, setQuick] = useState<Customer | null>(null)
  const [panel, setPanel] = useState<{ kind: CustomerPanel; customer: Customer } | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  const action = useAction(first.reload)
  const items = [...(first.data ?? []), ...more.rows]
  // The figures beside the customers are read for the rows on the screen; without them the list still works.
  const ids = items.map((c) => c.id).join(',')
  const figures = useLoad(useCallback(async () => {
    const all = ids ? ids.split(',') : []
    const parts = await Promise.all(Array.from({ length: Math.ceil(all.length / 200) }, (_, i) => admin.customerFigures(all.slice(i * 200, (i + 1) * 200)).catch(() => [])))
    return new Map(parts.flat().map((f) => [f.customerId, f]))
  }, [admin, ids])).data
  const sorted = useSort(items, { code: (c) => c.code, name: (c) => c.name, phone: (c) => c.phone ?? '', city: (c) => c.placePath?.[0]?.name ?? '', specialty: (c) => c.specialty ?? '', type: (c) => typeLabel(c.type), owner: (c) => c.ownerEmail ?? '', addedBy: (c) => c.createdByEmail ?? '', addedOn: (c) => c.createdAt, approval: (c) => c.approvalStatus, priority: (c) => t(`web.priority.${c.priority}`) })
  const head = { sort: sorted.sort, onSort: sorted.toggle }

  async function archive(customer: Customer) {
    if (!(await confirmAction({ title: t('web.customers.archive'), text: t('web.customers.confirmArchive', { customer: `${customer.code} · ${customer.name}` }), confirm: t('web.customers.archive'), danger: true }))) return
    void action.run(() => admin.archiveCustomer(customer.id))
  }

  async function loadMore() {
    const of = first.data
    try {
      const page = await admin.customers(items[items.length - 1], archived, term, filters)
      setNext({ of, rows: [...more.rows, ...page], done: page.length < 100 })
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  // From the quick view: the long edit form is a page of its own, everything else a pop-up in place of the sheet.
  function act(kind: CustomerPanel, customer: Customer) {
    setQuick(null)
    if (kind === 'edit') onEdit(customer)
    else setPanel({ kind, customer })
  }
  const actionsOf = (customer: Customer): CustomerPanel[] => [
    ...(canEdit && !archived ? ['edit' as const] : []),
    'profile', 'hours', 'history',
    ...(!archived && customer.approvalStatus === 'approved' && pages.includes('orders') && can(me, 'orders.create') ? ['order' as const] : []),
    ...(!archived && pages.includes('payments') && can(me, 'payments.record') ? ['payment' as const] : []),
  ]
  const bulkDone = () => {
    setTicked([])
    first.reload()
  }
  const finish = (message: string) => {
    setPanel(null)
    onSaved(message)
  }

  return (
    <div className="space-y-4">
      <div className="panel space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input aria-label={t('web.customers.search')} placeholder={t('web.customers.search')} className="min-w-64 flex-1" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="tool-button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
            <SlidersHorizontal className="size-4" aria-hidden="true" />{t('web.customers.filtersTitle')}{activeFilters > 0 ? ` (${activeFilters})` : ''}
          </button>
          {canArchive && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={archived} onChange={(e) => { setArchived(e.target.checked); setTicked([]) }} />
              {t('web.customers.showArchived')}
            </label>
          )}
        </div>
        <SavedViews admin={admin} page="customers" value={activeFilters > 0 || term ? { ...filters, q: term } : null} onApply={({ q, ...rest }: CustomerFilters & { q?: string }) => { setSearch(q ?? ''); setFilters(rest) }} />
        {showFilters && <CustomerFilterBar admin={admin} users={users.data ?? []} filters={filters} onChange={setFilters} money={money} />}
      </div>
      {(error ?? action.error) && <p role="alert" className="text-sm text-red-700">{error ?? action.error}</p>}
      {first.data && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="me-auto text-slate-600">{t('web.customers.shown', { count: items.length })}</span>
          {(canPrioritise || (canAssign && !archived)) && (
            <button className="tool-button" onClick={() => setBulk(true)}><UsersRound className="size-4" aria-hidden="true" />{t('web.customers.bulk')}{ticked.length > 0 ? ` (${ticked.length})` : ''}</button>
          )}
          <button className="tool-button" onClick={() => downloadCsv(sorted.rows ?? items)}><Download className="size-4" aria-hidden="true" />{t('web.customers.exportCsv')}</button>
        </div>
      )}
      <LoadState load={first} empty={t('web.customers.noneFound')} action={term || activeFilters > 0 ? { label: t('web.state.clearFilters'), onClick: () => { setSearch(''); setFilters({}) } } : undefined} />
      {items.length > 0 && (
        <div className="panel overflow-x-auto">
          <table className="data-table w-full text-sm">
            <thead>
              <tr>
                {(canPrioritise || canAssign) && <th className="tick-cell"><SelectAll ids={items.map((c) => c.id)} ticked={ticked} onChange={setTicked} /></th>}
                <SortTh id="name" also={{ id: 'code', label: t('web.customers.code') }} {...head}>{t('web.customers.name')}</SortTh>
                <SortTh id="type" also={{ id: 'specialty', label: t('web.customers.specialty') }} {...head}>{t('web.customers.type')}</SortTh>
                <SortTh id="phone" {...head}>{t('web.customers.phone')}</SortTh>
                <SortTh id="city" {...head}>{t('web.customers.city')}</SortTh>
                {money && <th>{t('web.customers.balance')}</th>}
                {money && <th title={t('web.customers.boughtHint')}>{t('web.customers.bought')}</th>}
                <th>{t('web.customers.lastVisit')}</th>
                <SortTh id="owner" {...head}>{t('web.customers.owner')}</SortTh>
                <SortTh id="addedOn" also={{ id: 'addedBy', label: t('web.customers.addedBy') }} {...head}>{t('web.customers.addedOn')}</SortTh>
                <SortTh id="approval" {...head}>{t('web.customers.approval')}</SortTh>
                <SortTh id="priority" {...head}>{t('web.customers.priority')}</SortTh>
                <th>{t('web.c360.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {sorted.rows?.map((customer) => (
                <tr key={customer.id} className="border-t">
                  {(canPrioritise || canAssign) && (
                    <td className="tick-cell">
                      <input type="checkbox" aria-label={t('web.customers.tick', { code: customer.code })} checked={ticked.includes(customer.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, customer.id] : ticked.filter((id) => id !== customer.id))} />
                    </td>
                  )}
                  <td>
                    <div className="flex items-center gap-3 text-start">
                      <Avatar name={customer.name} />
                      <div className="min-w-40">
                        <a className="font-semibold text-brand-700 hover:underline" href={customerFileHash(customer.id)} target="_blank" rel="opener" title={t('web.c360.openFile')} aria-label={t('web.customers.open', { customer: customer.name })}><bdi>{customer.name}</bdi></a>
                        <div className="text-xs text-slate-600"><bdi>{customer.code}</bdi></div>
                      </div>
                    </div>
                  </td>
                  <td>{typeLabel(customer.type)}{customer.specialty && <div className="text-xs text-slate-600">{t(`specialty.${customer.specialty}` as TextKey)}</div>}</td>
                  <td className="whitespace-nowrap">{customer.phone ? <><bdi dir="ltr">{customer.phone}</bdi><WhatsAppButton phone={customer.phone} who={customer.name} /></> : '—'}</td>
                  <td title={placeText(customer)}>{customer.placePath?.[0]?.name ?? '—'}{(customer.placePath?.length ?? 0) > 1 && <div className="text-xs text-slate-600">{customer.placePath!.at(-1)!.name}</div>}</td>
                  {money && <td><Amounts list={figures?.get(customer.id)?.balance} owes /></td>}
                  {money && <td><Amounts list={figures?.get(customer.id)?.bought} /></td>}
                  <td className="whitespace-nowrap">{figures?.get(customer.id)?.lastVisitAt ? day.format(new Date(figures.get(customer.id)!.lastVisitAt!)) : '—'}</td>
                  <td>{customer.ownerEmail ?? '—'}</td>
                  <td>{day.format(new Date(customer.createdAt))}{customer.createdByEmail && <div className="text-xs text-slate-600">{customer.createdByEmail}</div>}</td>
                  <td><ApprovalBadge status={customer.approvalStatus} /></td>
                  <td><PriorityBadge priority={customer.priority} /></td>
                  <td>
                    <div className="flex justify-center gap-1">
                      <button className="icon-button" aria-label={t('web.customers.quickView', { customer: customer.name })} title={t('web.c360.details')} onClick={() => setQuick(customer)}><Eye className="size-4" aria-hidden="true" /></button>
                      {canEdit && !archived && <button className="icon-button" aria-label={`${t('web.customers.edit')} ${customer.code}`} title={t('web.customers.edit')} onClick={() => onEdit(customer)}><Pencil className="size-4" aria-hidden="true" /></button>}
                      {canArchive && (
                        <button
                          className="icon-button"
                          aria-label={`${archived ? t('web.customers.restore') : t('web.customers.archive')} ${customer.code}`}
                          title={archived ? t('web.customers.restore') : t('web.customers.archive')}
                          disabled={action.busy}
                          onClick={() => (archived ? void action.run(() => admin.restoreCustomer(customer.id)) : void archive(customer))}
                        >
                          {archived ? <ArchiveRestore className="size-4" aria-hidden="true" /> : <Archive className="size-4" aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {first.data?.length === 100 && !more.done && <button className="border px-4 py-2 text-sm" onClick={() => void loadMore()}>{t('web.action.loadMore')}</button>}

      {bulk && (
        <FormModal title={t('web.customers.bulk')} wide onClose={() => setBulk(false)}>
          <div className="space-y-4">
            <p className="text-sm text-slate-600">{t('web.customers.bulkHint', { count: ticked.length })}</p>
            {canAssign && !archived && <CustomerOwnerBar admin={admin} users={users.data ?? []} ticked={ticked} onDone={bulkDone} />}
            {canPrioritise && <CustomerPriorityBar admin={admin} ticked={ticked} onDone={bulkDone} />}
          </div>
        </FormModal>
      )}
      {quick && <CustomerQuickView key={quick.id} admin={admin} customer={quick} fileHref={customerFileHash(quick.id)} canMove={can(me, ...Permissions.moveCustomers) && !archived} actions={actionsOf(quick)} onAction={(kind) => act(kind, quick)} onClose={() => setQuick(null)} />}
      {panel?.kind === 'profile' && (
        <FormModal title={t('web.customers.profileTitle', { customer: `${panel.customer.code} · ${panel.customer.name}` })} wide onClose={() => setPanel(null)}>
          <CustomerProfileEditor admin={admin} customer={panel.customer} canEdit={canEdit && !archived} onClose={() => { setPanel(null); first.reload() }} />
        </FormModal>
      )}
      {panel?.kind === 'hours' && (
        <FormModal title={t('web.customers.visitHoursTitle', { customer: `${panel.customer.code} · ${panel.customer.name}` })} wide onClose={() => setPanel(null)}>
          <VisitWindowsEditor admin={admin} customer={panel.customer} canEdit={canEdit && !archived} onClose={() => setPanel(null)} />
        </FormModal>
      )}
      {panel?.kind === 'history' && (
        <FormModal title={t('web.history.title', { customer: panel.customer.name })} wide onClose={() => setPanel(null)}>
          <CustomerHistoryPanel admin={admin} customer={panel.customer} onClose={() => setPanel(null)} />
        </FormModal>
      )}
      {panel?.kind === 'order' && <FormModal title={`${t('web.c360.newOrder')} · ${panel.customer.name}`} wide onClose={() => setPanel(null)}><NewOrderForm admin={admin} fixedCustomer={panel.customer} onPlaced={finish} /></FormModal>}
      {panel?.kind === 'payment' && <FormModal title={`${t('web.c360.newPayment')} · ${panel.customer.name}`} wide onClose={() => setPanel(null)}><RecordForm admin={admin} fixedCustomer={panel.customer} canRefund={can(me, ...Permissions.managePayments)} onSaved={finish} /></FormModal>}
    </div>
  )
}
