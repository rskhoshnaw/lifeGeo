import { useCallback, useState } from 'react'
import { Banknote, Bell, MapPinCheck, Navigation, PenLine, Phone, Plus, ScanBarcode, Smartphone, WifiOff } from 'lucide-react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type PlannedVisit } from '../api/admin.ts'
import { ApprovalQueue } from '../components/ApprovalQueue.tsx'
import { Badge } from '../components/Badge.tsx'
import { BalanceLines } from '../components/customerParts.tsx'
import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Block, SoonButton, SoonHead } from '../components/Planned.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useLoad } from '../components/useLoad.ts'
import { WhatsAppButton } from '../components/WhatsAppButton.tsx'
import { t, type TextKey } from '../i18n.ts'
import { problems, status } from './liveStatus.ts'
import { NewOrderForm } from './OrdersPage.tsx'
import { RecordForm } from './PaymentsPage.tsx'

const text = (id: string) => t(`web.field.${id}` as TextKey)
const mapUrl = (latitude: number, longitude: number) => `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`
const over = ['Completed', 'Failed', 'Cancelled', 'Postponed']
type Role = 'rep' | 'driver' | 'warehouse' | 'manager'

// The field workspace (design guide 4.25): what a field manager needs on a phone to follow the people outside and see what went wrong. One column, wide buttons.
// Check-in, the signature of the receiver and the barcode camera belong to the phone app; here they are off and say so.
export function MobileFieldPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const roles = ([['rep', pages.includes('visits')], ['driver', pages.includes('orders')], ['warehouse', pages.includes('warehouse')], ['manager', true]] as [Role, boolean][]).filter(([, ok]) => ok).map(([id]) => id)
  const [role, setRole] = useState<Role>(roles[0]!)
  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.mobileField')} hint={text('hint')} missing={text('missing')} />
      <Tabs name="field" label={t('web.tab.mobileField')} value={role} onChange={(id) => setRole(id as Role)} items={roles.map((id) => ({ id, label: text(`role.${id}`) }))} />
      {roles.map((id) => (
        <TabPanel key={id} name="field" id={id} active={role === id} className="mx-auto max-w-3xl space-y-4">
          {role === id && id === 'rep' && <Rep admin={admin} me={me} pages={pages} />}
          {role === id && id === 'driver' && <Driver admin={admin} pages={pages} />}
          {role === id && id === 'warehouse' && <Store admin={admin} onOpen={onOpen} />}
          {role === id && id === 'manager' && <Manager admin={admin} me={me} pages={pages} onOpen={onOpen} />}
        </TabPanel>
      ))}
    </section>
  )
}

const Problem = ({ error }: { error: string | null }) => error && <p role="alert" className="text-sm text-red-700">{error}</p>

function Rep({ admin, me, pages }: { admin: AdminApi; me: Me; pages: string[] }) {
  const today = iraqToday()
  const [person, setPerson] = useState('')
  const users = useLoad(useCallback(() => admin.users(), [admin]))
  const plan = useLoad(useCallback(() => admin.visitPlan(today), [admin, today]))
  const map = pages.includes('map')
  const live = useLoad(useCallback(async () => (map ? admin.liveMap() : []), [admin, map]))
  const visits = (plan.data ?? []).filter((v) => v.userId === person && v.status !== 'Cancelled')
  const done = visits.filter((v) => v.status === 'Completed').length
  const next = visits.find((v) => !over.includes(v.status))
  const phone = live.data?.find((e) => e.userId === person)
  const withVisits = new Set((plan.data ?? []).map((v) => v.userId))
  const faults = phone ? problems(phone) : []
  return (
    <>
      <Block title={text('day')} hint={text('dayHint')}>
        <Field wide>
          <select aria-label={text('person')} value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">{t('web.planned.choose')}</option>
            {users.data?.filter((u) => withVisits.has(u.id)).map((u) => <option key={u.id} value={u.id}>{u.email ?? u.id}</option>)}
          </select>
        </Field>
        <Problem error={plan.error ?? users.error} />
        {plan.data?.length === 0 && <p className="mt-3 text-sm text-slate-600">{text('noVisits')}</p>}
        {person && plan.data && (
          <div className="mt-5">
            <div className="mb-2 flex justify-between text-sm"><span>{text('progress')}</span><strong><bdi>{done} / {visits.length}</bdi></strong></div>
            <div className="h-2 rounded-full bg-slate-200" role="progressbar" aria-label={text('progress')} aria-valuenow={done} aria-valuemin={0} aria-valuemax={visits.length}><div className="h-full rounded-full bg-chart-1" style={{ width: `${visits.length ? (done / visits.length) * 100 : 0}%` }} /></div>
          </div>
        )}
      </Block>
      {person && plan.data && (next ? <Stop key={next.id} admin={admin} me={me} pages={pages} visit={next} /> : <p className="panel p-6 text-center text-slate-600">{text('allDone')}</p>)}
      {person && map && (
        <Block title={text('phone')} hint={text('phoneHint')} end={<Smartphone className="size-5 text-slate-500" aria-hidden="true" />}>
          <Problem error={live.error} />
          {live.data && !phone && <p className="text-sm text-slate-600">{text('noShift')}</p>}
          {phone && (
            <div className="space-y-3 text-sm">
              <Badge tone={phone.isLive ? 'good' : 'warn'}>{status(phone)}</Badge>
              {faults.length > 0
                ? <ul className="list-disc space-y-1 ps-5 text-red-700">{faults.map((p) => <li key={p}>{t(p)}</li>)}</ul>
                : <p className="text-slate-600">{phone.health ? text('phoneFine') : t('web.map.oldApp')}</p>}
            </div>
          )}
        </Block>
      )}
    </>
  )
}

/** The next customer of the day, with everything a manager does for the visitor from here. */
function Stop({ admin, me, pages, visit }: { admin: AdminApi; me: Me; pages: string[]; visit: PlannedVisit }) {
  const [open, setOpen] = useState<'order' | 'payment' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const money = pages.includes('payments')
  const customers = pages.includes('customers')
  const canMap = customers && pages.includes('map')
  const file = useLoad(useCallback(async () => (customers ? admin.customer(visit.customerId) : null), [admin, customers, visit.customerId]))
  const balance = useLoad(useCallback(async () => (money ? admin.customerBalance(visit.customerId) : null), [admin, money, visit.customerId]))
  const place = useLoad(useCallback(async () => (canMap ? ((await admin.mapCustomers()).find((c) => c.id === visit.customerId) ?? null) : null), [admin, canMap, visit.customerId]))
  const customer = { id: visit.customerId, code: visit.customerCode ?? '', name: visit.customerName ?? '' }
  const saved = (text: string) => { setOpen(null); setMessage(text); balance.reload() }
  const phone = file.data?.phone
  return (
    <Block title={text('next')} hint={visit.plannedTime?.slice(0, 5)} end={<Badge tone="info">{t(`app.status.${visit.status}` as TextKey)}</Badge>}>
      <p className="text-xl font-bold"><bdi>{customer.code} · {customer.name}</bdi></p>
      {file.data?.address && <p className="text-sm text-slate-600">{file.data.address}</p>}
      {phone && <p className="mt-1 text-sm"><bdi dir="ltr">{phone}</bdi> <WhatsAppButton phone={phone} who={customer.name} /></p>}
      <Problem error={file.error} />
      {money && (
        <div className="tile mt-4">
          <div className="text-sm text-slate-600">{t('web.planned.f.balance')}</div>
          {balance.error ?? (balance.data ? <BalanceLines items={balance.data.items} /> : '…')}
        </div>
      )}
      {message && <p role="status" className="mt-4 rounded-md bg-green-100 px-4 py-3 text-sm text-green-800">{message}</p>}
      <div className="mt-4 grid gap-2 sm:grid-cols-2 [&>*]:justify-center">
        {place.data && <a className="tool-button" href={mapUrl(place.data.latitude, place.data.longitude)} target="_blank" rel="noopener noreferrer"><Navigation className="size-4" aria-hidden="true" />{text('way')}</a>}
        {phone && <a className="tool-button" href={`tel:${phone.replace(/[^\d+]/g, '')}`}><Phone className="size-4" aria-hidden="true" />{text('call')}</a>}
        {pages.includes('orders') && can(me, ...Permissions.createOrders) && <button className="tool-button" onClick={() => setOpen('order')}><Plus className="size-4" aria-hidden="true" />{text('order')}</button>}
        {money && can(me, ...Permissions.recordPayments) && <button className="tool-button" onClick={() => setOpen('payment')}><Banknote className="size-4" aria-hidden="true" />{text('collect')}</button>}
        <SoonButton label={text('checkIn')} icon={MapPinCheck} />
      </div>
      {open === 'order' && <FormModal title={text('order')} wide onClose={() => setOpen(null)}><NewOrderForm admin={admin} fixedCustomer={customer} onPlaced={saved} /></FormModal>}
      {open === 'payment' && <FormModal title={text('collect')} onClose={() => setOpen(null)}><RecordForm admin={admin} fixedCustomer={customer} onSaved={saved} /></FormModal>}
    </Block>
  )
}

const onTheRoad = ['handed_over', 'picked_up', 'on_the_way']

function Driver({ admin, pages }: { admin: AdminApi; pages: string[] }) {
  const orders = useLoad(useCallback(async () => (await admin.orders()).filter((o) => onTheRoad.includes(o.status)), [admin]))
  const canMap = pages.includes('customers') && pages.includes('map')
  const places = useLoad(useCallback(async () => (canMap ? admin.mapCustomers() : []), [admin, canMap]))
  return (
    <Block title={text('road')} hint={text('roadHint')}>
      <Problem error={orders.error ?? places.error} />
      {orders.data?.length === 0 && <p className="text-sm text-slate-600">{text('noRoad')}</p>}
      <ul className="space-y-3">
        {orders.data?.map((o) => {
          const place = places.data?.find((c) => c.id === o.customerId)
          return (
            <li key={o.id} className="tile space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0"><p className="font-bold"><bdi>{o.customerCode} · {o.customerName}</bdi></p><p className="text-sm text-slate-600"><bdi>{o.number}</bdi>{o.driverEmail && <> · <bdi>{o.driverEmail}</bdi></>}</p></div>
                <Badge tone="info">{t(`web.orders.status.${o.status}` as TextKey)}</Badge>
              </div>
              <div className="flex flex-wrap gap-2">
                {place && <a className="tool-button" href={mapUrl(place.latitude, place.longitude)} target="_blank" rel="noopener noreferrer"><Navigation className="size-4" aria-hidden="true" />{text('way')}</a>}
                <SoonButton label={text('sign')} icon={PenLine} />
              </div>
            </li>
          )
        })}
      </ul>
    </Block>
  )
}

const inStore = ['placed', 'preparing', 'ready']

function Store({ admin, onOpen }: { admin: AdminApi; onOpen: (id: string) => void }) {
  const orders = useLoad(useCallback(async () => (await admin.warehouseOrders('')).filter((o) => inStore.includes(o.status)), [admin]))
  return (
    <Block title={text('store')} hint={text('storeHint')}>
      <Problem error={orders.error} />
      <div className="mb-4 flex flex-wrap gap-2"><button className="tool-button bg-brand-700" onClick={() => onOpen('warehouse')}>{text('openStore')}</button><SoonButton label={text('scan')} icon={ScanBarcode} /></div>
      {orders.data?.length === 0 && <p className="text-sm text-slate-600">{text('noStore')}</p>}
      <ul className="space-y-3">
        {orders.data?.map((o) => (
          <li key={o.id} className="tile flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><p className="font-bold"><bdi>{o.number}</bdi></p><p className="text-sm text-slate-600"><bdi>{o.customerName}</bdi> · {o.warehouseName}</p></div>
            <Badge tone="info">{t(`web.orders.status.${o.status}` as TextKey)}</Badge>
          </li>
        ))}
      </ul>
    </Block>
  )
}

function Manager({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [map, alerts, errors] = ['map', 'alerts', 'clientErrors'].map((p) => pages.includes(p)) as [boolean, boolean, boolean]
  const live = useLoad(useCallback(async () => (map ? admin.liveMap() : null), [admin, map]))
  const fresh = useLoad(useCallback(async () => (alerts ? admin.alertCount() : null), [admin, alerts]))
  const failed = useLoad(useCallback(async () => (errors ? admin.clientErrors() : null), [admin, errors]))
  const faulty = live.data?.filter((e) => problems(e).length > 0) ?? []
  const quiet = live.data?.filter((e) => !e.isLive) ?? []
  const door = (id: string, icon: typeof Bell, label: string, value: number | undefined, error: string | null) => {
    const Icon = icon
    return <button className="panel kpi-card" onClick={() => onOpen(id)}><span className="flex items-center justify-between gap-2 text-sm text-slate-600">{label}<Icon className="size-5" aria-hidden="true" /></span><span className="text-2xl font-bold">{value ?? (error ? t('web.reports.noValue') : '…')}</span>{error && <span role="alert" className="text-xs text-red-700">{error}</span>}</button>
  }
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {map && door('map', Smartphone, text('onShift'), live.data?.length, live.error)}
        {alerts && door('alerts', Bell, text('newAlerts'), fresh.data ?? undefined, fresh.error)}
        {errors && door('clientErrors', WifiOff, text('errors'), failed.data?.length, failed.error)}
      </div>
      {map && live.data && (
        <Block title={text('trouble')} hint={text('troubleHint')}>
          {faulty.length + quiet.length === 0 && <p className="text-sm text-slate-600">{text('noTrouble')}</p>}
          <ul className="space-y-3">
            {live.data.filter((e) => faulty.includes(e) || quiet.includes(e)).map((e) => (
              <li key={e.userId} className="tile">
                <div className="flex flex-wrap items-center justify-between gap-2"><bdi className="font-semibold">{e.email ?? e.userId}</bdi><span>{e.phone && <WhatsAppButton phone={e.phone} who={e.email ?? e.userId} />}</span></div>
                {!e.isLive && <p className="text-sm text-amber-800">{status(e)}</p>}
                {problems(e).map((p) => <p key={p} className="text-sm text-red-700">{t(p)}</p>)}
              </li>
            ))}
          </ul>
        </Block>
      )}
      <ApprovalQueue admin={admin} me={me} pages={pages} version={0} onOpen={onOpen} />
    </>
  )
}
