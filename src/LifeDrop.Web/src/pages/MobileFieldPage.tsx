import { useCallback, useState, type ReactNode } from 'react'
import { Banknote, MapPin, Phone, Plus, Warehouse } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type PlannedVisit } from '../api/admin.ts'
import { ApprovalQueue } from '../components/ApprovalQueue.tsx'
import { fieldRoles } from '../components/fieldRoles.ts'
import { DriverWork } from '../components/DriverWork.tsx'
import { FormModal } from '../components/Modal.tsx'
import { money } from '../components/money.ts'
import { PageHead, Status } from '../components/PageHead.tsx'
import { NotYet, TabbedView } from '../components/Planned.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { NewOrderForm } from './OrdersPage.tsx'
import { RecordForm } from './PaymentsPage.tsx'

const closed = ['Completed', 'Failed', 'Cancelled']

// The field desk (design guide 4.25), made for a phone of 390 px first. It reads what the user already may read; a driver works his orders here too (step 5.176); check-in needs the phone app, which checks the position.
export function MobileFieldPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const roles = fieldRoles(me, pages)
  const [role, setRole] = useState<string>(roles[0] ?? 'seller')
  return (
    <section className="mx-auto max-w-xl space-y-5 p-4 sm:p-6">
      <PageHead title={t('web.tab.mobileField')} note={t('web.soon.mobileField')} />
      <TabbedView name="field" label={t('web.tab.mobileField')} value={role} onChange={setRole} items={roles.map((r) => ({ id: r, label: t(`web.soon.role.${r}`) }))}>
        {role === 'seller' && <Seller admin={admin} me={me} pages={pages} />}
        {role === 'driver' && <Driver admin={admin} />}
        {role === 'stock' && <Stock admin={admin} onOpen={() => onOpen('warehouse')} />}
        {role === 'manager' && <ApprovalQueue admin={admin} me={me} pages={pages} version={0} onOpen={onOpen} />}
      </TabbedView>
    </section>
  )
}

const Card = ({ children }: { children: ReactNode }) => <article className="panel space-y-4 p-5">{children}</article>
const CallLink = ({ phone }: { phone: string }) => <a className="tool-button no-underline" href={`tel:${phone}`}><Phone className="size-4" aria-hidden="true" />{t('web.soon.call')}</a>

const nextCustomer = (visits: PlannedVisit[] | null) => visits?.find((v) => !closed.includes(v.status))?.customerId ?? null

function Seller({ admin, me, pages }: { admin: AdminApi; me: Me; pages: string[] }) {
  const [open, setOpen] = useState<'order' | 'payment' | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const plan = useLoad(useCallback(() => admin.visitPlan(iraqToday(), me.id), [admin, me.id]))
  const visits = (plan.data ?? []).filter((v) => v.status !== 'Cancelled')
  const next = visits.find((v) => !closed.includes(v.status))
  const nextId = nextCustomer(plan.data)
  const readCustomer = can(me, ...Permissions.customers)
  const customer = useLoad(useCallback(async () => (nextId && readCustomer ? admin.customer(nextId) : null), [admin, nextId, readCustomer]))
  const c = customer.data?.id === nextId ? customer.data : null
  const done = (message: string) => { setOpen(null); setSaved(message) }
  return (
    <>
      {plan.error && <p role="alert" className="text-sm text-red-700">{plan.error}</p>}
      {saved && <p role="status" className="tile text-sm text-green-800">{saved}</p>}
      {plan.data && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><div className="text-sm text-slate-600">{t('web.soon.todayRoute')}</div><div className="text-xl font-bold">{t('web.dash.visits', { done: visits.filter((v) => v.status === 'Completed').length, planned: visits.length })}</div></div>
            {pages.includes('orders') && can(me, ...Permissions.createOrders) && <button className="tool-button bg-brand-700" onClick={() => setOpen('order')}><Plus className="size-4" aria-hidden="true" />{t('web.orders.new')}</button>}
          </div>
        </Card>
      )}
      {plan.data && !next && <p className="panel p-5 text-sm text-slate-600">{t(visits.length === 0 ? 'web.soon.noVisits' : 'web.soon.allVisited')}</p>}
      {next && (
        <Card>
          <div><div className="text-sm text-slate-600">{t('web.soon.nextStop')}{next.plannedTime && <> · <bdi>{next.plannedTime.slice(0, 5)}</bdi></>}</div><h3 className="text-lg font-semibold">{next.customerName ?? next.customerCode}</h3>{c?.address && <p className="text-sm text-slate-600">{c.address}</p>}</div>
          <div className="flex flex-wrap gap-2 text-sm">
            {c && pages.includes('payments') && can(me, ...Permissions.recordPayments) && <button className="tool-button" onClick={() => setOpen('payment')}><Banknote className="size-4" aria-hidden="true" />{t('web.c360.newPayment')}</button>}
            {c?.phone && <CallLink phone={c.phone} />}
          </div>
          <NotYet labels={[t('web.soon.checkIn')]} reason={t('web.soon.onlyApp')} />
        </Card>
      )}
      {open === 'order' && <FormModal title={t('web.orders.new')} wide onClose={() => setOpen(null)}><NewOrderForm admin={admin} onPlaced={done} {...(c ? { fixedCustomer: c } : {})} /></FormModal>}
      {open === 'payment' && c && <FormModal title={t('web.c360.newPayment')} wide onClose={() => setOpen(null)}><RecordForm admin={admin} fixedCustomer={c} onSaved={done} /></FormModal>}
    </>
  )
}

function Driver({ admin }: { admin: AdminApi }) {
  // The list has no address or phone; each open order is read for them.
  const list = useLoad(useCallback(async () => Promise.all((await admin.deliveries()).map((o) => admin.delivery(o.id))), [admin]))
  return (
    <>
      {list.error && <p role="alert" className="text-sm text-red-700">{list.error}</p>}
      {list.data && <Card><div className="text-xl font-bold">{t('web.soon.dropsLeft', { count: list.data.length })}</div></Card>}
      {list.data?.map((o) => {
        const at = o.delivery
        return (
          <Card key={o.id}>
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold"><bdi>{o.number}</bdi></h3><p>{o.customerName}</p>{at?.address && <p className="text-sm text-slate-600">{at.address}</p>}</div><Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status></div>
            {!o.pricesHidden && <p className="font-semibold">{money(o.total, o.currency)}</p>}
            <div className="flex flex-wrap gap-2 text-sm">
              {at?.latitude != null && at.longitude != null && <a className="tool-button no-underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${at.latitude},${at.longitude}`}><MapPin className="size-4" aria-hidden="true" />{t('web.soon.navigate')}</a>}
              {at?.phone && <CallLink phone={at.phone} />}
            </div>
            <DriverWork admin={admin} order={o} onDone={list.reload} />
          </Card>
        )
      })}
    </>
  )
}

function Stock({ admin, onOpen }: { admin: AdminApi; onOpen: () => void }) {
  const orders = useLoad(useCallback(() => admin.warehouseOrders(''), [admin]))
  return (
    <>
      {orders.error && <p role="alert" className="text-sm text-red-700">{orders.error}</p>}
      {orders.data && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3"><div className="text-xl font-bold">{t('web.soon.openPicks', { count: orders.data.length })}</div><button className="tool-button bg-brand-700" onClick={onOpen}><Warehouse className="size-4" aria-hidden="true" />{t('web.soon.openWarehouse')}</button></div>
        </Card>
      )}
      {orders.data?.map((o) => <div key={o.id} className="panel flex flex-wrap items-center justify-between gap-2 p-4 text-sm"><div><div className="font-semibold"><bdi>{o.number}</bdi></div>{o.customerName} · {o.warehouseName}</div><Status value={o.status}>{t(`web.orders.status.${o.status}` as TextKey)}</Status></div>)}
    </>
  )
}
