import { LoadState } from '../components/states.tsx'
import { Download } from 'lucide-react'
import { Commissions } from '../components/Commissions.tsx'
import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, PageHead } from '../components/PageHead.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, can, iraqToday, Permissions, type CityTargetRow, type Me, type Place, type Product, type TargetRow, type UserSummary } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { downloadText } from '../components/download.ts'
import { targetLines, targetsCsv, type TargetView } from '../components/targetReport.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { unitLabel } from './productView.ts'

const views: { value: TargetView; label: TextKey }[] = [
  { value: 'visitor', label: 'web.targets.byVisitor' },
  { value: 'product', label: 'web.targets.byProduct' },
  { value: 'detail', label: 'web.targets.detail' },
]

// Sales targets (plan step 5.5): the target of every visitor and product for a month (in the product's unit, boxes) and what was really delivered of the orders the visitor placed.
// Managers with targets.manage set and clear targets; the report is seen by visitor, by product or in detail and can be downloaded.
export function TargetsPage({ admin, me }: { admin: AdminApi; me: Me }) {
  const [month, setMonth] = useState(iraqToday().slice(0, 7))
  const [view, setView] = useState<TargetView>('visitor')
  // Visitors or cities (step 5.76): the targets of a city are for the whole company, so a supervisor of a region gets "forbidden" for them.
  const [mode, setMode] = useState<'visitors' | 'cities'>('visitors')
  const visitorRows = useLoad(useCallback(() => (mode === 'visitors' ? admin.targets(`${month}-01`) : Promise.resolve([] as TargetRow[])), [admin, month, mode]))
  const cityRows = useLoad(useCallback(() => (mode === 'cities' ? admin.cityTargets(`${month}-01`) : Promise.resolve([] as CityTargetRow[])), [admin, month, mode]))
  const cityList = useLoad(useCallback(() => (mode === 'cities' ? admin.places(null).catch(() => [] as Place[]) : Promise.resolve([] as Place[])), [admin, mode])).data ?? []   // step 5.87: the province next to the city
  const provinceOf = new Map(cityList.map((c) => [c.id, c.provinceName]))
  // A city is shown like a visitor: the same lines by "who", by product and in detail.
  const rows = mode === 'visitors' ? visitorRows : { ...cityRows, data: cityRows.data?.map((r): TargetRow => ({ userId: r.cityId, userEmail: provinceOf.get(r.cityId) ? `${r.cityName} · ${provinceOf.get(r.cityId)}` : r.cityName, productId: r.productId, productCode: r.productCode, productName: r.productName, unit: r.unit, target: r.target, actual: r.actual })) }
  const manage = can(me, ...Permissions.manageTargets)
  const lines = targetLines(rows.data ?? [], view)
  const aimed = lines.filter((l) => l.percent !== null)   // the lines that have a target
  const [setting, setSetting] = useState(false)
  const firstLabel = (v: { value: TargetView; label: TextKey }): TextKey => (mode === 'cities' && v.value === 'visitor' ? 'web.targets.byCity' : v.label)

  return (
    <section className="space-y-5 p-6">
      <PageHead title={t('web.targets.title')}>
        <button className="tool-button" disabled={lines.length === 0} onClick={() => downloadText(`targets-${month}-${view}.csv`, targetsCsv(lines, t(firstLabel(views.find((v) => v.value === view)!))), 'text/csv;charset=utf-8')}>
          <Download className="size-4" aria-hidden="true" />{t('web.reports.download')}
        </button>
        {manage && <AddButton label={t('web.targets.setOne')} onClick={() => setSetting(true)} />}
      </PageHead>
      <p className="max-w-4xl text-xs text-slate-600">{t('web.targets.note')}</p>
      <Tabs name="targets" label={t('web.targets.mode')} value={mode} onChange={(id) => setMode(id as 'visitors' | 'cities')} items={[{ id: 'visitors', label: t('web.targets.modeVisitors') }, { id: 'cities', label: t('web.targets.modeCities') }]} />
      <TabPanel name="targets" id={mode} active className="space-y-5">
      <div className="toolbar">
        <Field><input type="month" aria-label={t('web.targets.month')} className="rounded border px-2 py-1" max={iraqToday().slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field>
        {views.map((v) => (
          <label key={v.value} className="flex min-h-10 items-center gap-2">
            <input type="radio" name="targetView" checked={view === v.value} onChange={() => setView(v.value)} />
            {t(firstLabel(v))}
          </label>
        ))}
      </div>
      {aimed.length > 0 && (
        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          {([['web.targets.withTarget', aimed.length, ''], ['web.targets.reached', aimed.filter((l) => l.percent! >= 100).length, 'text-green-800'], ['web.targets.behind', aimed.filter((l) => l.percent! < 50).length, 'text-red-700']] as const).map(([label, value, tone]) => (
            <div key={label} className="panel kpi-card"><span className="text-slate-600">{t(label)}</span><span className={`text-2xl font-bold ${tone}`}>{value}</span></div>
          ))}
        </div>
      )}
      <LoadState load={{ ...rows, data: rows.data ?? null }} empty={t('web.targets.none')} />
      {lines.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t(firstLabel(views.find((v) => v.value === view)!))}</th>
              <th>{t('web.targets.target')}</th>
              <th>{t('web.targets.delivered')}</th>
              <th>{t('web.targets.percent')}</th>
              <th>{t('web.targets.untargeted')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key} className="border-b">
                <td className="py-2">{l.label}</td>
                <td>{l.target > 0 ? `${l.target}${l.unit ? ` ${unitLabel(l.unit)}` : ''}` : '—'}</td>
                <td>{`${l.actual}${l.unit ? ` ${unitLabel(l.unit)}` : ''}`}</td>
                <td>
                  {l.percent === null ? '—' : (
                    <div className="flex items-center gap-3">
                      <span aria-hidden="true" className="h-2 w-28 shrink-0 overflow-hidden rounded-full bg-slate-200"><span className={`block h-full rounded-full ${l.percent >= 100 ? 'bg-green-800' : l.percent < 50 ? 'bg-red-700' : 'bg-brand-600'}`} style={{ width: `${Math.min(100, l.percent)}%` }} /></span>
                      <strong className={l.percent >= 100 ? 'text-green-800' : l.percent < 50 ? 'text-red-700' : ''}>{l.percent}%</strong>
                    </div>
                  )}
                </td>
                <td>{l.untargeted > 0 ? l.untargeted : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      </TabPanel>
      {!can(me, ...Permissions.reports) && can(me, ...Permissions.createOrders) && <Commissions admin={admin} me={me} />}
      {manage && setting && (
        <FormModal title={`${t('web.targets.setOne')} · ${month}`} wide onClose={() => setSetting(false)}>
          {mode === 'visitors' ? <TargetForm admin={admin} month={month} onChanged={visitorRows.reload} /> : <CityTargetForm admin={admin} month={month} onChanged={cityRows.reload} />}
        </FormModal>
      )}
    </section>
  )
}

// Set (or clear, with 0 or an empty box) the target of one visitor for one product in the chosen month.
export function TargetForm({ admin, month, onChanged }: { admin: AdminApi; month: string; onChanged: () => void }) {
  const users = useLoad(useCallback(() => admin.users(), [admin]))
  const products = useLoad(useCallback(() => admin.products(false), [admin]))
  const [userId, setUserId] = useState('')
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [saved, setSaved] = useState(false)
  const action = useAction(onChanged)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    const amount = quantity.trim() === '' ? null : Number(quantity)
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return
    const done = await action.run(async () => (await admin.setTarget(userId, productId, `${month}-01`, amount), true))
    if (done) setSaved(true)
  }

  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <h3 className="font-medium sm:col-span-2">{t('web.targets.set', { month })}</h3>
      {(action.error ?? users.error ?? products.error) && <p role="alert" className="text-red-700 sm:col-span-2">{action.error ?? users.error ?? products.error}</p>}
      <Field><select aria-label={t('web.targets.visitor')} className="rounded border px-2 py-1" required value={userId} onChange={(e) => setUserId(e.target.value)}>
        <option value="">{t('web.targets.chooseVisitor')}</option>
        {(users.data ?? []).filter((u: UserSummary) => u.isActive).map((u: UserSummary) => (
          <option key={u.id} value={u.id}>{u.email ?? u.id}</option>
        ))}
      </select></Field>
      <Field><select aria-label={t('web.targets.product')} className="rounded border px-2 py-1" required value={productId} onChange={(e) => setProductId(e.target.value)}>
        <option value="">{t('web.targets.chooseProduct')}</option>
        {(products.data ?? []).map((p: Product) => (
          <option key={p.id} value={p.id}>{`${p.code} · ${p.name} (${unitLabel(p.unit)})`}</option>
        ))}
      </select></Field>
      <Field><input aria-label={t('web.targets.quantity')} className="rounded border px-2 py-1" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
      <button className="rounded bg-brand-700 px-3 py-1 text-white disabled:opacity-50" disabled={action.busy || !userId || !productId}>{t('web.places.save')}</button>
      <p className="text-xs text-slate-600 sm:col-span-2">{t('web.targets.clearHint')}</p>
      {saved && <p role="status" className="text-green-700 sm:col-span-2">{t('web.users.updated')}</p>}
    </form>
  )
}

// Set (or clear, with 0 or an empty box) the target of one city for one product in the chosen month (step 5.76).
export function CityTargetForm({ admin, month, onChanged }: { admin: AdminApi; month: string; onChanged: () => void }) {
  const cities = useLoad(useCallback(() => admin.places(null), [admin]))
  const products = useLoad(useCallback(() => admin.products(false), [admin]))
  const [cityId, setCityId] = useState('')
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [saved, setSaved] = useState(false)
  const action = useAction(onChanged)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaved(false)
    const amount = quantity.trim() === '' ? null : Number(quantity)
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return
    const done = await action.run(async () => (await admin.setCityTarget(cityId, productId, `${month}-01`, amount), true))
    if (done) setSaved(true)
  }

  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <p className="text-slate-600 sm:col-span-2">{t('web.targets.setCity', { month })}</p>
      {(action.error ?? cities.error ?? products.error) && <p role="alert" className="text-red-700 sm:col-span-2">{action.error ?? cities.error ?? products.error}</p>}
      <Field><select aria-label={t('web.targets.city')} className="rounded border px-2 py-1" required value={cityId} onChange={(e) => setCityId(e.target.value)}>
        <option value="">{t('web.targets.chooseCity')}</option>
        {(cities.data ?? []).map((c: Place) => (
          <option key={c.id} value={c.id}>{c.name}</option>
        ))}
      </select></Field>
      <Field><select aria-label={t('web.targets.product')} className="rounded border px-2 py-1" required value={productId} onChange={(e) => setProductId(e.target.value)}>
        <option value="">{t('web.targets.chooseProduct')}</option>
        {(products.data ?? []).map((p: Product) => (
          <option key={p.id} value={p.id}>{`${p.code} · ${p.name} (${unitLabel(p.unit)})`}</option>
        ))}
      </select></Field>
      <Field><input aria-label={t('web.targets.quantity')} className="rounded border px-2 py-1" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
      <button className="rounded bg-brand-700 px-3 py-1 text-white disabled:opacity-50" disabled={action.busy || !cityId || !productId}>{t('web.places.save')}</button>
      <p className="text-xs text-slate-600 sm:col-span-2">{t('web.targets.clearHint')}</p>
      {saved && <p role="status" className="text-green-700 sm:col-span-2">{t('web.users.updated')}</p>}
    </form>
  )
}
