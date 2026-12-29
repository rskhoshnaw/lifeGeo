import { LoadState } from './states.tsx'
import { ArrowLeft } from 'lucide-react'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { useCallback, useMemo, useState } from 'react'
import { AdminApi, type WarehouseStockRow } from '../api/admin.ts'
import { Share } from './PageHead.tsx'
import { ScanButton } from './ScanButton.tsx'
import { expiryStatus } from '../pages/productView.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from './useLoad.ts'
import { unitLabel } from '../pages/productView.ts'
import { ask } from './ask.tsx'
import { SendForApproval } from './WorkApprovals.tsx'

const askDamaged = async (product: string, now: number) => (await ask({
  title: `${t('web.stock.setDamaged')} · ${product}`, confirm: t('web.ask.yes'),
  fields: [{ label: t('web.stock.damagedPrompt'), initial: String(now), required: true, check: (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? null : t('web.error.badData')) }],
}))?.[0]

const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

interface WarehouseSummary {
  id: string
  code: string
  name: string
  city: string | null
  rows: WarehouseStockRow[]
  units: number
  counted: number
  empty: number
}

// Stock per warehouse and per product (owner request 2026-11-13): the managers see every warehouse, a warehouse worker only his own (the server decides).
// Each warehouse has its own row of figures; "edit" opens its products so the quantities can be counted and saved. Below, every product with the total of all warehouses.
// The damaged and expired goods of one product in a warehouse (step 5.56): how many are held apart, and for those who may edit: write sellable stock off into them (an expired product offers it
// with the whole quantity) and set the figure after the goods were thrown away.
function DamagedControls({ admin, r, canEdit, onChanged }: { admin: AdminApi; r: WarehouseStockRow; canEdit: boolean; onChanged: () => void }) {
  const action = useAction(onChanged)
  const [open, setOpen] = useState(false)
  const expired = r.counted && r.quantity > 0 && expiryStatus(r.expiryDate) === 'expired'
  const [quantity, setQuantity] = useState(String(r.quantity))
  const [reason, setReason] = useState<'expired' | 'damaged'>(expired ? 'expired' : 'damaged')
  const [note, setNote] = useState('')
  const damaged = r.damaged ?? 0
  if (!canEdit && damaged === 0) return null
  return (
    <div className="text-xs">
      {damaged > 0 && <div className="font-medium text-amber-800">{t('web.stock.damaged')}: {number(damaged)} {unitLabel(r.unit)}</div>}
      {!open && action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      {canEdit && (
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {r.counted && r.quantity > 0 && (
            <button type="button" className={`rounded border px-2 py-0.5 ${expired ? 'border-red-400 text-red-700' : ''}`} aria-label={`${expired ? t('web.stock.expiredNow') : t('web.stock.writeOff')} ${r.productName}`} onClick={() => { setQuantity(String(r.quantity)); setOpen(true) }}>
              {expired ? t('web.stock.expiredNow') : t('web.stock.writeOff')}
            </button>
          )}
          {damaged > 0 && (
            <button type="button" className="rounded border px-2 py-0.5" aria-label={`${t('web.stock.setDamaged')} ${r.productName}`} disabled={action.busy}
              onClick={async () => { const text = await askDamaged(r.productName, damaged); if (text !== undefined) void action.run(() => admin.setDamagedStock(r.warehouseId, r.productId, Number(text))) }}>
              {t('web.stock.setDamaged')}
            </button>
          )}
        </div>
      )}
      {open && (
        <FormModal title={`${t('web.stock.writeOff')}: ${r.productName}`} onClose={() => setOpen(false)}>
          <div className="grid gap-4 text-sm">
            {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
            <Field><input aria-label={`${t('web.stock.writeOffQty')} ${r.productName}`} type="number" min={0} step="any" className="rounded border px-2 py-1" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
            <Field><select aria-label={`${t('web.returns.reason')} ${r.productName}`} className="rounded border px-2 py-1" value={reason} onChange={(e) => setReason(e.target.value as 'expired' | 'damaged')}>
              <option value="expired">{t('web.stock.reason.expired')}</option>
              <option value="damaged">{t('web.stock.reason.damaged')}</option>
            </select></Field>
            <Field><input aria-label={`${t('web.stock.writeOffNote')} ${r.productName}`} maxLength={300} className="rounded border px-2 py-1" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <button type="button" className="rounded bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !(Number(quantity) > 0) || Number(quantity) > r.quantity}
              onClick={() => void action.run(async () => { await admin.writeOffStock(r.warehouseId, r.productId, Number(quantity), reason, note.trim() || null); setOpen(false) })}>
              {t('web.stock.writeOffDo')}
            </button>
            {action.code === 'APPROVAL_REQUIRED' && <SendForApproval admin={admin} request={() => ({ kind: 'stock_correction', warehouseId: r.warehouseId, productId: r.productId, writeOff: { quantity: Number(quantity), reason, note: note.trim() || null } })} />}
          </div>
        </FormModal>
      )}
    </div>
  )
}

export function WarehouseStock({ admin, canEdit, seesValue = false }: { admin: AdminApi; canEdit: boolean; seesValue?: boolean }) {
  const stock = useLoad(useCallback(() => admin.warehouseStock(), [admin]))
  // What the goods cost (step 5.172), only for who may see costs; the stock itself is shown without it.
  const value = useLoad(useCallback(() => (seesValue ? admin.stockValue().catch(() => null) : Promise.resolve(null)), [admin, seesValue])).data
  const action = useAction(stock.reload)
  const [open, setOpen] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  // The products of the opened warehouse as cards with photos or as a table (owner request 2026-11-26); the photo comes with every stock row.
  const [view, setView] = useState<'gallery' | 'table'>('gallery')
  const [find, setFind] = useState('')
  const [onlyOpen, setOnlyOpen] = useState(false)   // only the products not counted yet
  const warehouses = useMemo(() => {
    const map = new Map<string, WarehouseSummary>()
    for (const r of stock.data ?? []) {
      const w = map.get(r.warehouseId) ?? { id: r.warehouseId, code: r.warehouseCode, name: r.warehouseName, city: r.cityName, rows: [], units: 0, counted: 0, empty: 0 }
      w.rows.push(r)
      w.units += r.quantity
      if (r.counted) w.counted += 1
      if (r.counted && r.quantity === 0) w.empty += 1
      map.set(r.warehouseId, w)
    }
    return [...map.values()]
  }, [stock.data])

  const products = useMemo(() => {
    const map = new Map<string, { id: string; code: string; name: string; unit: string; total: number; where: string[] }>()
    for (const r of stock.data ?? []) {
      const p = map.get(r.productId) ?? { id: r.productId, code: r.productCode, name: r.productName, unit: r.unit, total: 0, where: [] }
      p.total += r.quantity
      if (r.quantity > 0) p.where.push(`${r.cityName ?? r.warehouseName}: ${number(r.quantity)}`)
      map.set(r.productId, p)
    }
    return [...map.values()]
  }, [stock.data])

  // Warnings: counted stock at or below the product's limit, and products that expire within 90 days (by the product's expiry day).
  const low = (stock.data ?? []).filter((r) => r.counted && r.minStock != null && r.quantity <= r.minStock)
  const soonLimit = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10)
  const expiring = [...new Map((stock.data ?? []).filter((r) => r.expiryDate && r.expiryDate <= soonLimit).map((r) => [r.productId, r])).values()]

  const draftOf = (r: WarehouseStockRow) => drafts[`${r.warehouseId}:${r.productId}`] ?? String(r.quantity)
  const [asked, setAsked] = useState<{ name: string; warehouseId: string; productId: string; quantity: number } | null>(null)   // the last count that was sent
  const save = (r: WarehouseStockRow) => {
    setAsked({ name: r.productName, warehouseId: r.warehouseId, productId: r.productId, quantity: Number(draftOf(r)) })
    return action.run(async () => {
      const quantity = Number(draftOf(r))
      await admin.setWarehouseStock(r.warehouseId, r.productId, quantity)
      setDrafts((d) => {
        const next = { ...d }
        delete next[`${r.warehouseId}:${r.productId}`]
        return next
      })
    })
  }

  if (stock.error) return <LoadState load={stock} />
  if (!stock.data) return null
  const current = warehouses.find((w) => w.id === open)
  const q = find.trim().toLowerCase()
  const shownRows = (current?.rows ?? []).filter((r) => (!q || r.productCode.toLowerCase().includes(q) || r.productName.toLowerCase().includes(q) || r.barcode?.toLowerCase() === q) && (!onlyOpen || !r.counted))

  // One warehouse, in place of the list: its products are counted here.
  if (current) return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center gap-2">
        <button type="button" className="icon-button" aria-label={t('web.c360.back')} title={t('web.c360.back')} onClick={() => setOpen(null)}><ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" /></button>
        <h3 className="text-lg font-semibold">{current.code} · {current.name}{current.city ? ` · ${current.city}` : ''}</h3>
      </div>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      {action.code === 'APPROVAL_REQUIRED' && asked && (
        <div className="space-y-2" key={`${asked.productId}:${asked.quantity}`}><p className="font-semibold">{asked.name}: {number(asked.quantity)}</p>
          <SendForApproval admin={admin} request={() => ({ kind: 'stock_correction', warehouseId: asked.warehouseId, productId: asked.productId, count: { quantity: asked.quantity } })} /></div>
      )}
      <div className="toolbar">
        <Field><input aria-label={t('web.catalog.search')} className="rounded border px-2 py-1" value={find} onChange={(e) => setFind(e.target.value)} /></Field>
        <ScanButton onCode={setFind} />
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          {t('web.stock.onlyNotCounted')}
        </label>
        <div className="ms-auto inline-flex overflow-hidden rounded border" role="group">
          {(['gallery', 'table'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} className={`px-3 py-1 ${view === v ? 'bg-slate-800 text-white' : 'bg-white'}`} onClick={() => setView(v)}>
              {t(`web.catalog.${v}`)}
            </button>
          ))}
        </div>
      </div>
      {view === 'gallery' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shownRows.map((r) => {
            const photo = r.photoKey
            const status = expiryStatus(r.expiryDate)
            return (
              <div key={r.productId} className="overflow-hidden rounded-xl border bg-white shadow-sm">
                {photo ? <img src={admin.productPhotoUrl(photo)} alt="" loading="lazy" className="h-32 w-full bg-slate-100 object-contain" /> : <div aria-hidden className="flex h-32 items-center justify-center bg-slate-100 text-3xl opacity-60">💊</div>}
                <div className="space-y-1 p-2">
                  <div className="line-clamp-2 min-h-10 font-semibold">{r.productName}</div>
                  <div className="text-xs text-slate-500">{r.productCode}{(r.reserved ?? 0) > 0 && ` · ${t('web.stock.reserved', { reserved: number(r.reserved ?? 0), free: number(r.quantity - (r.reserved ?? 0)) })}`}</div>
                  {status !== 'none' && status !== 'ok' && <div className={`text-xs ${status === 'expired' ? 'font-semibold text-red-600' : 'text-orange-600'}`}>{r.expiryDate}</div>}
                  {canEdit ? (
                    <div className="flex flex-wrap items-center gap-1">
                      <input aria-label={t('web.stock.quantityOf', { name: r.productName })} type="number" min={0} step="any" className="min-w-20 flex-1 basis-20 rounded border px-2 py-1" value={draftOf(r)}
                        onChange={(e) => setDrafts({ ...drafts, [`${r.warehouseId}:${r.productId}`]: e.target.value })} />
                      <span className="shrink-0 text-xs whitespace-nowrap">{unitLabel(r.unit)}</span>
                      <button className="shrink-0 rounded border px-2 py-1 whitespace-nowrap" aria-label={t('web.stock.saveOf', { name: r.productName })} disabled={action.busy || draftOf(r).trim() === '' || Number(draftOf(r)) === r.quantity} onClick={() => void save(r)}>
                        {t('web.stock.save')}
                      </button>
                    </div>
                  ) : (
                    <div className="font-bold">{r.counted ? `${number(r.quantity)} ${unitLabel(r.unit)}` : t('web.stock.notCounted')}</div>
                  )}
                  <DamagedControls admin={admin} r={r} canEdit={canEdit} onChanged={stock.reload} />
                </div>
              </div>
            )
          })}
        </div>
      ) : shownRows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr>
              <th>{t('web.stock.product')}</th>
              <th>{t('web.orders.quantity')}</th>
              <th>{t('web.stock.damaged')}</th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((r) => (
              <tr key={r.productId}>
                <td>
                  <div>{r.productCode} · {r.productName}</div>
                  {(r.reserved ?? 0) > 0 && <div className="text-xs font-normal text-slate-600">{t('web.stock.reserved', { reserved: number(r.reserved ?? 0), free: number(r.quantity - (r.reserved ?? 0)) })}</div>}
                </td>
                <td>
                  {canEdit ? (
                    <div className="flex items-center gap-2">
                      <input aria-label={t('web.stock.quantityOf', { name: r.productName })} type="number" min={0} step="any" className="w-28 rounded border px-2 py-1" value={draftOf(r)}
                        onChange={(e) => setDrafts({ ...drafts, [`${r.warehouseId}:${r.productId}`]: e.target.value })} />
                      <span className="w-12">{unitLabel(r.unit)}</span>
                      <button className="rounded border px-2 py-1" aria-label={t('web.stock.saveOf', { name: r.productName })} disabled={action.busy || draftOf(r).trim() === '' || Number(draftOf(r)) === r.quantity} onClick={() => void save(r)}>
                        {t('web.stock.save')}
                      </button>
                    </div>
                  ) : r.counted ? `${number(r.quantity)} ${unitLabel(r.unit)}` : t('web.stock.notCounted')}
                </td>
                <td><DamagedControls admin={admin} r={r} canEdit={canEdit} onChanged={stock.reload} /></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {shownRows.length === 0 && <p className="text-slate-600">{t('web.catalog.noResults')}</p>}
    </div>
  )

  const card = (label: string, value: string, tone = '') => (
    <div className="panel kpi-card">
      <span className="text-slate-600">{label}</span>
      <span className={`text-2xl font-bold ${tone}`}>{value}</span>
    </div>
  )

  if (warehouses.length === 0) return <p className="text-sm text-slate-600">{t('web.stock.none')}</p>
  return (
    <div className="space-y-5 text-sm">
      <div className={`grid grid-cols-2 gap-3 ${value ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        {value && card(t('web.stock.value'), `${number(value.value)} IQD`)}
        {card(t('web.stock.units'), number(warehouses.reduce((sum, w) => sum + w.units, 0)))}
        {card(t('web.stock.empty'), number(warehouses.reduce((sum, w) => sum + w.empty, 0)))}
        {card(t('web.stock.low'), String(low.length), low.length > 0 ? 'text-amber-800' : '')}
        {card(t('web.stock.expiring'), String(expiring.length), expiring.length > 0 ? 'text-red-700' : '')}
      </div>
      <div className={low.length + expiring.length > 0 ? 'grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]' : ''}>
        <div className="min-w-0 space-y-5">
          {warehouses.length > 0 && (
            <div className="table-scroll"><table className="w-full text-start">
              <thead>
                <tr className="border-b">
                  <th className="py-1">{t('web.stock.warehouse')}</th>
                  <th>{t('web.stock.city')}</th>
                  <th>{t('web.stock.counted')}</th>
                  <th>{t('web.stock.units')}</th>
                  <th>{t('web.stock.empty')}</th>
                  {value && <th>{t('web.stock.value')}</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {warehouses.map((w) => (
                  <tr key={w.id} className="border-b">
                    <td className="py-1">{w.code} · {w.name}</td>
                    <td>{w.city ?? '—'}</td>
                    <td>{w.counted} / {w.rows.length}</td>
                    <td>{number(w.units)}</td>
                    <td>{w.empty}</td>
                    {value && <td className="whitespace-nowrap"><bdi dir="ltr">{number(value.warehouses.find((x) => x.warehouseId === w.id)?.value ?? 0)}</bdi></td>}
                    <td className="text-end">
                      <button className="rounded border px-2 py-1" aria-label={t('web.stock.open', { name: w.name })} onClick={() => setOpen(w.id)}>
                        {t(canEdit ? 'web.stock.edit' : 'web.stock.view')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          {value && value.withoutCost > 0 && <p role="note" className="text-xs text-slate-600">{t('web.stock.valueMissing', { count: value.withoutCost })}</p>}
          {products.length > 0 && warehouses.length > 0 && (
            <div className="table-scroll"><table className="w-full text-start">
              <thead>
                <tr className="border-b">
                  <th className="py-1">{t('web.stock.product')}</th>
                  <th>{t('web.stock.total')}</th>
                  <th>{t('web.stock.where')}</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="border-b">
                    <td className="py-1">{p.code} · {p.name}</td>
                    <td>{number(p.total)} {unitLabel(p.unit)}</td>
                    <td>{p.where.join(' · ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
        {low.length + expiring.length > 0 && (
          <div className="grid items-start gap-5 md:grid-cols-2 xl:grid-cols-1">
            {low.length > 0 && (
              <div role="status" className="panel p-4">
                <strong className="text-amber-800">{t('web.stock.low')}</strong>
                <ul tabIndex={0} aria-label={t('web.stock.low')} className="mt-2 max-h-80 divide-y overflow-y-auto">
                  {low.map((r) => (
                    <li key={`${r.warehouseId}:${r.productId}`} className="py-2">{r.warehouseName}: {r.productCode} · {r.productName} — {number(r.quantity)} {unitLabel(r.unit)}<span className="block text-xs text-slate-600">{t('web.stock.minimum', { count: number(r.minStock!) })}</span><Share value={r.quantity} of={r.minStock!} /></li>
                  ))}
                </ul>
              </div>
            )}
            {expiring.length > 0 && (
              <div role="status" className="panel p-4">
                <strong className="text-red-700">{t('web.stock.expiring')}</strong>
                <ul tabIndex={0} aria-label={t('web.stock.expiring')} className="mt-2 max-h-80 divide-y overflow-y-auto">
                  {expiring.map((r) => (
                    <li key={r.productId} className="py-2">{r.productCode} · {r.productName} — {r.expiryDate}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
