import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
import { FormModal, Modal } from '../components/Modal.tsx'
import { Field } from '../components/Field.tsx'
import { ask } from '../components/ask.tsx'
import { Barcode, Download, FileUp, LayoutGrid, Pill, Rows3 } from 'lucide-react'
import { Badge } from '../components/Badge.tsx'
import { EmptyState, LoadState } from '../components/states.tsx'
import { BulkBar, SelectAll, useSelection } from '../components/selection.tsx'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { BarcodeLabels } from '../components/BarcodeLabels.tsx'
import { ProductImport } from '../components/DoctorImport.tsx'
import { ScanButton } from '../components/ScanButton.tsx'
import { compressImage } from '../lib/compressImage.ts'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { moneyProblemKey, parseMoney } from './moneyInput.ts'
import { AdminApi, can, doctorSpecialties, Permissions, type CityPrice, type CustomerDiscount, type Me, type Place, type Product, type ProductInput } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { expiryStatus, filterProducts, isLow, productUnits, unitLabel, type ProductFilters, type ProductUnit } from './productView.ts'
import { useAction, useLoad } from '../components/useLoad.ts'

const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

const noFilters: ProductFilters = { text: '', specialty: '', manufacturer: '', stock: '', expiry: '' }

const askLastDay = async (title: string, target: string) => (await ask({ title, confirm: t('web.catalog.endRule'), fields: [{ label: t('web.ask.lastDay', { target }), type: 'date', required: true }] }))?.[0]

// Products and prices (plan step 2.1): everyone with catalog.read looks; the sales manager (catalog.manage) adds and edits products and
// price rules. The server decides which price a customer pays; the check at the bottom shows exactly that.
export function CatalogPage({ admin, me, startNew = false, openId = null }: { admin: AdminApi; me: Me; startNew?: boolean; openId?: string | null }) {
  const canManage = can(me, ...Permissions.manageCatalog)
  const [search, setSearch] = useState('')
  const [inactive, setInactive] = useState(false)
  const [editing, setEditing] = useState<Product | 'new' | null>(startNew ? 'new' : null)
  const [newCount, setNewCount] = useState(0)   // a new key empties the form after "Save and new product"
  const [view, setView] = useState<'gallery' | 'table'>('gallery')
  const [filters, setFilters] = useState<ProductFilters>(noFilters)
  // The product whose details are open, as an id: the details have Previous / Next over the products on screen (owner request 2026-11-27)
  const [detailsId, setDetailsId] = useState<string | null>(openId)
  const [rulesFor, setRulesFor] = useState<Product | null>(null)
  const [importing, setImporting] = useState(false)
  const [labels, setLabels] = useState<Product[] | null>(null)
  const products = useLoad(useCallback(() => admin.products(canManage && inactive, search.trim()), [admin, canManage, inactive, search]))
  const quick = useAction(products.reload)

  // The list changes one thing at a time (status or base price); the server takes the whole product, so everything else is sent as it is.
  const asInput = (p: Product, change: Partial<ProductInput>): ProductInput => ({
    name: p.name, nameCkb: p.nameCkb, nameAr: p.nameAr, nameEn: p.nameEn, unit: p.unit, currency: p.currency, basePrice: p.basePrice, status: p.status, ...change,
  })

  async function changePrice(p: Product) {
    const check = (text: string) => {
      const { problem } = parseMoney(text, p.currency)
      return problem ? t(moneyProblemKey(problem), { currency: p.currency }) : null
    }
    const answer = await ask({ title: `${t('web.catalog.changePrice')} · ${p.name}`, confirm: t('web.catalog.changePrice'), fields: [{ label: t('web.catalog.pricePrompt', { code: p.code, currency: p.currency }), initial: String(p.basePrice), required: true, check }] })
    if (!answer) return
    const parsed = parseMoney(answer[0]!, p.currency)
    if (!parsed.problem) void quick.run(() => admin.updateProduct(p.id, asInput(p, { basePrice: parsed.value })))
  }

  const makers = [...new Set((products.data ?? []).map((p) => p.manufacturer?.trim()).filter((m): m is string => !!m))].sort((a, b) => a.localeCompare(b))
  const shown = filterProducts(products.data ?? [], filters)
  const filtered = shown.length < (products.data?.length ?? 0)
  const clearFilters = () => { setFilters(noFilters); setSearch('') }
  const selection = useSelection(shown.map((p) => p.id))
  const chosen = shown.filter((p) => selection.has(p.id))
  const detailsIndex = detailsId ? shown.findIndex((p) => p.id === detailsId) : -1

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.catalog.title')} badge={products.data && <Badge>{filtered ? t('web.catalog.countOf', { count: shown.length, total: products.data.length }) : t('web.catalog.count', { count: shown.length })}</Badge>}>
        {shown.length > 0 && <button type="button" className="tool-button" onClick={() => exportProducts(shown)}><Download className="size-4" aria-hidden="true" />CSV</button>}
        {canManage && <button type="button" className="tool-button" onClick={() => setImporting(true)}><FileUp className="size-4" aria-hidden="true" />{t('web.productImport.title')}</button>}
        {canManage && <AddButton label={t('web.catalog.newProduct')} onClick={() => setEditing('new')} />}
      </PageHead>
      <div className="toolbar">
        <Field wide><input type="search" aria-label={t('web.catalog.search')} value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <ScanButton onCode={setSearch} />
        <Field><select aria-label={t('web.catalog.specialty')} value={filters.specialty} onChange={(e) => setFilters({ ...filters, specialty: e.target.value })}>
          <option value="">{t('web.catalog.allSpecialties')}</option>
          {doctorSpecialties.map((x) => (
            <option key={x} value={x}>{t(`specialty.${x}` as TextKey)}</option>
          ))}
        </select></Field>
        <Field><select aria-label={t('web.catalog.manufacturer')} value={filters.manufacturer} onChange={(e) => setFilters({ ...filters, manufacturer: e.target.value })}>
          <option value="">{t('web.catalog.allManufacturers')}</option>
          {makers.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select></Field>
        <Field><select aria-label={t('web.catalog.stock')} value={filters.stock} onChange={(e) => setFilters({ ...filters, stock: e.target.value as ProductFilters['stock'] })}>
          <option value="">{t('web.catalog.allStock')}</option>
          <option value="in">{t('web.catalog.inStock')}</option>
          <option value="low">{t('web.stock.low')}</option>
          <option value="out">{t('web.catalog.outOfStock')}</option>
        </select></Field>
        <Field><select aria-label={t('web.catalog.expiry')} value={filters.expiry} onChange={(e) => setFilters({ ...filters, expiry: e.target.value as ProductFilters['expiry'] })}>
          <option value="">{t('web.export.any')}</option>
          <option value="soon">{t('web.stock.expiring')}</option>
          <option value="expired">{t('web.catalog.expired')}</option>
        </select></Field>
        <div className="segments" role="group">
          {(['gallery', 'table'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} className="flex items-center gap-1.5" onClick={() => setView(v)}>
              {v === 'gallery' ? <LayoutGrid className="size-4" aria-hidden="true" /> : <Rows3 className="size-4" aria-hidden="true" />}{t(`web.catalog.${v}`)}
            </button>
          ))}
        </div>
        {canManage && (
          <>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={inactive} onChange={(e) => setInactive(e.target.checked)} />
              {t('web.catalog.showInactive')}
            </label>
          </>
        )}
      </div>
      {/* The form of a new or edited product opens over the list (owner decision, step 5.144) */}
      {editing && (
        <FormModal title={editing === 'new' ? t('web.catalog.newProduct') : t('web.catalog.editProduct', { code: editing.code })} wide onClose={() => setEditing(null)}>
        <ProductForm
          key={editing === 'new' ? `new-${newCount}` : editing.id}
          admin={admin}
          product={editing === 'new' ? null : editing}
          onDone={(next) => {
            if (next) setNewCount((n) => n + 1)
            setEditing(next ? 'new' : null)
            products.reload()
          }}
        />
        </FormModal>
      )}
      {importing && <FormModal title={t('web.productImport.title')} wide onClose={() => setImporting(false)}><ProductImport admin={admin} onImported={products.reload} /></FormModal>}
      {labels && <BarcodeLabels products={labels} onClose={() => setLabels(null)} />}
      {quick.error && <p role="alert" className="text-sm text-red-700">{quick.error}</p>}
      <LoadState load={products} />
      {products.data && shown.length === 0 && <EmptyState text={t('web.catalog.noResults')} action={filtered || search ? { label: t('web.state.clearFilters'), onClick: clearFilters } : undefined} />}
      {shown.length > 0 && view === 'gallery' && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {shown.map((p) => (
            <button key={p.id} type="button" aria-label={p.name} onClick={() => setDetailsId(p.id)} className={`panel flex flex-col overflow-hidden text-start transition hover:-translate-y-0.5 hover:shadow-md ${p.status === 'inactive' || p.available === false ? 'opacity-60' : ''}`}>
              <ProductPhoto admin={admin} product={p} className="h-36 w-full" />
              <div className="flex w-full flex-1 flex-col gap-1.5 p-3">
                <span className="text-xs text-slate-600"><bdi>{p.code}</bdi></span>
                <span className="line-clamp-2 text-sm font-semibold">{p.name}</span>
                {p.scientificName && <span className="truncate text-xs text-slate-600"><bdi>{p.scientificName}</bdi></span>}
                <span className="flex flex-wrap gap-1"><StockBadge product={p} /><ExpiryBadge product={p} /></span>
                <span className="mt-auto pt-1 text-base font-bold text-brand-700">{money(p.basePrice)} {p.currency}</span>
              </div>
            </button>
          ))}
        </div>
      )}
      {shown.length > 0 && view === 'table' && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="tick-cell"><SelectAll ids={shown.map((p) => p.id)} ticked={selection.ticked} onChange={selection.set} /></th>
              <th className="py-2">{t('web.catalog.code')}</th>
              <th>{t('web.catalog.name')}</th>
              <th>{t('web.catalog.unit')}</th>
              <th>{t('web.catalog.basePrice')}</th>
              <th>{t('web.catalog.specialty')}</th>
              <th>{t('web.catalog.stock')}</th>
              <th>{t('web.catalog.expiry')}</th>
              <th>{t('web.catalog.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="border-b">
                <td className="tick-cell"><input type="checkbox" aria-label={t('web.bulk.tick', { name: p.code })} checked={selection.has(p.id)} onChange={() => selection.toggle(p.id)} /></td>
                <td className="py-2 whitespace-nowrap">
                  {p.photoKey && <img src={admin.productPhotoUrl(p.photoKey)} alt="" className="me-2 inline h-9 w-9 rounded border bg-slate-100 object-contain" />}
                  {p.code}
                </td>
                <td className="min-w-44"><button type="button" className="text-start font-medium hover:text-brand-700" onClick={() => setDetailsId(p.id)}>{p.name}</button>{p.manufacturer && <div className="text-xs text-slate-600">{p.manufacturer}</div>}</td>
                <td>{unitLabel(p.unit)}</td>
                <td>
                  {money(p.basePrice)} {p.currency}
                </td>
                <td>{p.specialty ? t(`specialty.${p.specialty}` as TextKey) : ''}</td>
                <td><StockBadge product={p} />{(p.reservedQty ?? 0) > 0 && <div className="mt-1 text-xs text-slate-600">{t('web.catalog.reserved', { count: money(p.reservedQty!) })}</div>}</td>
                <td className="whitespace-nowrap">{p.expiryDate ? <><div>{p.expiryDate.slice(0, 10)}</div><ExpiryBadge product={p} short /></> : '—'}</td>
                <td><Status value={p.status}>{t(`web.catalog.${p.status}`)}</Status>{p.available === false && <em> · {t('web.catalog.unavailable')}</em>}</td>
                <td className="space-x-2 text-end whitespace-nowrap">
                  {canManage && (
                    <>
                      <button className="tool-button" aria-label={t('web.catalog.editProduct', { code: p.code })} onClick={() => setEditing(p)}>
                        {t('web.places.edit')}
                      </button>
                      <button className="tool-button" aria-label={`${t('web.catalog.changePrice')} ${p.code}`} disabled={quick.busy} onClick={() => void changePrice(p)}>
                        {t('web.catalog.changePrice')}
                      </button>
                      <button
                        className="tool-button"
                        aria-label={`${p.status === 'active' ? t('web.catalog.deactivate') : t('web.catalog.activate')} ${p.code}`}
                        disabled={quick.busy}
                        onClick={() => void quick.run(() => admin.updateProduct(p.id, asInput(p, { status: p.status === 'active' ? 'inactive' : 'active' })))}
                      >
                        {p.status === 'active' ? t('web.catalog.deactivate') : t('web.catalog.activate')}
                      </button>
                    </>
                  )}
                  <button className="tool-button" aria-label={t('web.catalog.cityPricesFor', { code: p.code })} onClick={() => setRulesFor(p)}>
                    {t('web.catalog.cityPrices')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <BulkBar count={view === 'table' ? chosen.length : 0} onClear={selection.clear}>
        <button className="tool-button" onClick={() => exportProducts(chosen)}><Download className="size-4" aria-hidden="true" />{t('web.bulk.csv')}</button>
        <button className="tool-button" onClick={() => setLabels(chosen)}><Barcode className="size-4" aria-hidden="true" />{t('web.labels.title')}</button>
      </BulkBar>
      {detailsIndex >= 0 && (
        <ProductDetails
          admin={admin}
          product={shown[detailsIndex]!}
          canManage={canManage}
          seesStock={can(me, ...Permissions.manageWarehouses, ...Permissions.reports)}
          position={{ index: detailsIndex, count: shown.length }}
          onMove={(delta) => setDetailsId(shown[(detailsIndex + delta + shown.length) % shown.length]!.id)}
          onClose={() => setDetailsId(null)}
          onLabels={(p) => { setDetailsId(null); setLabels([p]) }}
          onEdit={() => {
            setEditing(shown[detailsIndex]!)
            setDetailsId(null)
          }}
        />
      )}
      {rulesFor && (
        <FormModal title={t('web.catalog.cityPricesFor', { code: rulesFor.code })} wide onClose={() => setRulesFor(null)}>
          <CityPrices key={rulesFor.id} admin={admin} product={rulesFor} canManage={canManage} />
        </FormModal>
      )}
      {can(me, ...Permissions.customers) && <CustomerPrices admin={admin} canManage={canManage} />}
    </section>
  )
}

function ProductPhoto({ admin, product, className }: { admin: AdminApi; product: Product; className: string }) {
  return product.photoKey ? (
    <img src={admin.productPhotoUrl(product.photoKey)} alt="" loading="lazy" className={`${className} bg-slate-100 object-contain`} />
  ) : (
    <div aria-hidden className={`${className} flex items-center justify-center bg-slate-100 text-slate-500`}><Pill className="size-10" strokeWidth={1.25} /></div>
  )
}

// Everything entered for one product, opened from the gallery card.
function ProductDetails({ admin, product: p, canManage, seesStock, position, onMove, onClose, onEdit, onLabels }: { admin: AdminApi; product: Product; canManage: boolean; seesStock: boolean; position: { index: number; count: number }; onMove: (delta: number) => void; onClose: () => void; onEdit: () => void; onLabels: (product: Product) => void }) {
  // The arrow keys also move (in a right-to-left page the left arrow is "next"); Escape closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const rtl = document.documentElement.dir === 'rtl'
      if (e.key === 'ArrowRight') onMove(rtl ? -1 : 1)
      else if (e.key === 'ArrowLeft') onMove(rtl ? 1 : -1)
      else if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onMove, onClose])
  const status = expiryStatus(p.expiryDate)
  const rows: [string, string | null | undefined, string?][] = [
    [t('web.catalog.code'), p.code],
    [t('web.catalog.barcode'), p.barcode],
    [t('web.catalog.specialty'), p.specialty ? t(`specialty.${p.specialty}` as TextKey) : null],
    [t('web.catalog.manufacturer'), p.manufacturer],
    [t('web.catalog.unit'), unitLabel(p.unit)],
    [t('web.catalog.packSize'), p.packSize],
    [
      t('web.catalog.expiry'),
      p.expiryDate ? `${p.expiryDate.slice(0, 10)}${status === 'expired' ? ` · ${t('web.catalog.expired')}` : status === 'soon' ? ` · ${t('web.catalog.expiresSoon')}` : ''}` : null,
      status === 'expired' ? 'text-red-600' : status === 'soon' ? 'text-orange-600' : undefined,
    ],
    [t('web.catalog.stock'), p.stockQty == null ? null : p.inStock ? `${t('web.catalog.inStock')} (${money(p.stockQty)})` : t('web.catalog.outOfStock')],
    [t('web.catalog.status'), `${t(`web.catalog.${p.status}`)}${p.available === false ? ` · ${t('web.catalog.unavailable')}` : ''}`],
    [t('web.catalog.notes'), p.notes],
  ]
  return (
    <Modal label={t('web.catalog.details')} title={p.name} wide onClose={onClose}>
      <div className="grid gap-6 p-5 md:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="space-y-3">
          <ProductPhoto admin={admin} product={p} className="h-56 w-full rounded-lg" />
          <p className="text-2xl font-bold text-brand-700">{money(p.basePrice)} {p.currency} <span className="text-sm font-normal text-slate-600">/ {unitLabel(p.unit)}</span></p>
          <div className="flex flex-wrap gap-1"><StockBadge product={p} /><ExpiryBadge product={p} /></div>
        </div>
        <div className="min-w-0 space-y-5">
          {p.scientificName && <p className="text-slate-600"><bdi>{p.scientificName}</bdi></p>}
          <dl className="divide-y text-sm">
            {rows.filter(([, v]) => !!v).map(([label, value, color]) => (
              <div key={label} className="flex gap-3 py-2">
                <dt className="w-1/3 text-slate-600">{label}</dt>
                <dd className={`w-2/3 whitespace-pre-wrap ${color ?? ''}`}>{value}</dd>
              </div>
            ))}
          </dl>
          {seesStock && <ProductStock key={p.id} admin={admin} productId={p.id} />}
        </div>
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t bg-white px-5 py-3">
        {position.count > 1 && (
          <>
            <button type="button" className="tool-button" aria-label={t('web.catalog.previous')} onClick={() => onMove(-1)}>‹ {t('web.catalog.previous')}</button>
            <span className="text-xs text-slate-600">{position.index + 1} / {position.count}</span>
            <button type="button" className="tool-button" aria-label={t('web.catalog.next')} onClick={() => onMove(1)}>{t('web.catalog.next')} ›</button>
          </>
        )}
        <button type="button" className="tool-button ms-auto" onClick={() => onLabels(p)}><Barcode className="size-4" aria-hidden="true" />{t('web.labels.title')}</button>
        {canManage && <button type="button" className="tool-button bg-brand-700" onClick={onEdit}>{t('web.places.edit')}</button>}
      </div>
    </Modal>
  )
}

const exportProducts = (rows: Product[]) => downloadCsv('products.csv', [['code', 'barcode', 'name', 'scientific_name', 'specialty', 'manufacturer', 'unit', 'price', 'currency', 'stock', 'reserved', 'min_stock', 'expiry', 'status'],
  ...rows.map((p) => [p.code, p.barcode, p.name, p.scientificName, p.specialty, p.manufacturer, p.unit, p.basePrice, p.currency, p.stockQty, p.reservedQty, p.minStock, p.expiryDate?.slice(0, 10), p.status])])

function StockBadge({ product: p }: { product: Product }) {
  if (p.stockQty == null) return null
  return p.inStock ? <Badge tone={isLow(p) ? 'warn' : 'good'}>{t(isLow(p) ? 'web.stock.low' : 'web.catalog.inStock')} ({money(p.stockQty)})</Badge> : <Badge tone="bad">{t('web.catalog.outOfStock')}</Badge>
}

// The date is in the badge, unless it already stands beside it (`short`).
function ExpiryBadge({ product: p, short = false }: { product: Product; short?: boolean }) {
  const status = expiryStatus(p.expiryDate)
  if (status === 'none' || (short && status === 'ok')) return null
  const text = t(status === 'expired' ? 'web.catalog.expired' : status === 'soon' ? 'web.catalog.expiresSoon' : 'web.catalog.expiry')
  return <Badge tone={status === 'expired' ? 'bad' : status === 'soon' ? 'warn' : 'neutral'}>{text}{short ? '' : <> <bdi>{p.expiryDate!.slice(0, 10)}</bdi></>}</Badge>
}

// Where the product lies and in which batches; only for who may read the stock pages, as the same lists are shown there.
function ProductStock({ admin, productId }: { admin: AdminApi; productId: string }) {
  const stock = useLoad(useCallback(() => admin.warehouseStock().then((rows) => rows.filter((r) => r.productId === productId && r.counted)), [admin, productId]))
  const batches = useLoad(useCallback(() => admin.expiringBatches(3650).then((rows) => rows.filter((r) => r.productId === productId)), [admin, productId]))
  return (
    <div className="space-y-4 text-sm">
      <h4 className="font-semibold">{t('web.stock.title')}</h4>
      <LoadState load={stock} empty={t('web.stock.none')} />
      {stock.data && stock.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead><tr className="border-b"><th>{t('web.stock.warehouse')}</th><th>{t('web.catalog.stock')}</th><th>{t('web.catalog.reservedTitle')}</th><th>{t('web.stock.damaged')}</th></tr></thead>
          <tbody>{stock.data.map((r) => <tr key={r.warehouseId} className="border-b"><td>{r.warehouseName}</td><td className="font-semibold">{money(r.quantity)}</td><td>{money(r.reserved ?? 0)}</td><td>{money(r.damaged ?? 0)}</td></tr>)}</tbody>
        </table></div>
      )}
      {batches.data && batches.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead><tr className="border-b"><th>{t('web.expiring.batch')}</th><th>{t('web.expiring.expiry')}</th><th>{t('web.stock.warehouse')}</th><th>{t('web.catalog.stock')}</th></tr></thead>
          <tbody>{batches.data.map((r) => <tr key={`${r.warehouseId}-${r.batchNumber}-${r.expiryDate}`} className={`border-b ${r.daysLeft < 0 ? 'text-red-700' : ''}`}><td><bdi>{r.batchNumber}</bdi></td><td className="whitespace-nowrap">{r.expiryDate}</td><td>{r.warehouseName}</td><td className="font-semibold">{money(r.quantity)}</td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  )
}

// The units of a product (owner decision 2026-11-18); the English word is what is stored, the list shows it in the panel language. A unit an older product already has stays selectable.

function ProductForm({ admin, product, onDone }: { admin: AdminApi; product: Product | null; onDone: (saveAndNew?: boolean) => void }) {
  const [code, setCode] = useState(product?.code ?? '')
  const [name, setName] = useState(product?.name ?? '')
  const [unit, setUnit] = useState(product?.unit ?? '')
  const [currency, setCurrency] = useState<'IQD' | 'USD'>(product?.currency ?? 'IQD')
  const [price, setPrice] = useState(product ? String(product.basePrice) : '')
  const [status, setStatus] = useState<'active' | 'inactive'>(product?.status ?? 'active')
  const [specialty, setSpecialty] = useState(product?.specialty ?? '')
  const [scientific, setScientific] = useState(product?.scientificName ?? '')
  const [available, setAvailable] = useState(product?.available ?? true)
  const [minStock, setMinStock] = useState(product?.minStock == null ? '' : String(product.minStock))
  const [bonusPercent, setBonusPercent] = useState(product?.bonusPercent == null ? '' : String(product.bonusPercent))
  const [barcode, setBarcode] = useState(product?.barcode ?? '')
  const [packSize, setPackSize] = useState(product?.packSize ?? '')
  const [maker, setMaker] = useState(product?.manufacturer ?? '')
  const [expiry, setExpiry] = useState(product?.expiryDate ?? '')
  const [notes, setNotes] = useState(product?.notes ?? '')
  const [photo, setPhoto] = useState<File | null>(null)
  const [dropPhoto, setDropPhoto] = useState(false)
  const saveNext = useRef(false)   // true when "Save and new product" was pressed: the form opens empty after the save
  const formRef = useRef<HTMLFormElement>(null)
  const action = useAction(() => onDone(saveNext.current))
  const field = 'rounded border px-2 py-1'

  // Fields are kept as typed and trimmed only here, so spaces can be typed.
  // The price as typed: 10.440 and 10,440 are 10440 dinars; dinars have no fraction (owner request 2026-11-27).
  const parsedPrice = parseMoney(price, currency)
  const priceProblem = price.trim() !== '' && parsedPrice.problem ? t(moneyProblemKey(parsedPrice.problem), { currency }) : null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (parsedPrice.problem) return
    const input: ProductInput = {
      // The names in other languages are not entered any more (owner decision 2026-11-18); what an older product has is kept as it is.
      name: name.trim(), nameCkb: product?.nameCkb ?? null, nameAr: product?.nameAr ?? null, nameEn: product?.nameEn ?? null,
      unit: unit.trim(), currency, basePrice: parsedPrice.value ?? 0, status,
    }
    void action.run(async () => {
      let id = product?.id
      if (product) await admin.updateProduct(product.id, { ...input, code: code.trim() })
      else {
        // A new product: when a photo or any detail was filled in, they are saved right after it is created.
        const created = await admin.createProduct({ ...input, code: code.trim() })
        const extras = photo !== null || specialty !== '' || scientific.trim() !== '' || barcode.trim() !== '' || packSize.trim() !== '' || maker.trim() !== '' || expiry !== '' || notes.trim() !== '' || minStock.trim() !== '' || bonusPercent.trim() !== '' || !available
        if (!extras || !created.id) return
        id = created.id
      }
      if (!id) return
      await admin.setProductDetails(id, {
        specialty: specialty || null, manufacturer: maker.trim() || null, expiryDate: expiry || null,
        stockQty: null, notes: notes.trim() || null,   // stock lives in the warehouses only (step 5.53): the server ignores this figure
        scientificName: scientific.trim() || null, barcode: barcode.trim(), packSize: packSize.trim(),
        available, minStock: minStock.trim() === '' ? null : Number(minStock),
        bonusPercent: bonusPercent.trim() === '' ? null : Number(bonusPercent),
      })
      if (photo) await admin.setProductPhoto(id, await compressImage(photo))   // made smaller first (best quality within about 400 KB)
      else if (dropPhoto && product?.photoKey) await admin.removeProductPhoto(id)
    })
  }

  return (
    <form ref={formRef} onSubmit={submit} className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{product ? t('web.catalog.editProduct', { code: product.code }) : t('web.catalog.newProduct')}</h3>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="flex flex-wrap gap-2">
        <Field><input aria-label={t('web.catalog.code')} required className={field} maxLength={40} title={product ? t('web.catalog.codeFixed') : undefined} value={code} onChange={(e) => setCode(e.target.value)} /></Field>
        <Field><input aria-label={t('web.catalog.name')} required className={`${field} min-w-56`} maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.catalog.specialty')} className={field} value={specialty} onChange={(e) => setSpecialty(e.target.value)}>
          <option value="">{t('web.catalog.specialty')}</option>
          {doctorSpecialties.map((x) => (
            <option key={x} value={x}>{t(`specialty.${x}` as TextKey)}</option>
          ))}
        </select></Field>
        <label className="flex items-center gap-1" title={t('web.catalog.availableHint')}>
          <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} />
          {t('web.catalog.available')}
        </label>
        <Field><input aria-label={t('web.catalog.minStock')} type="number" min={0} step="any" className={field} value={minStock} onChange={(e) => setMinStock(e.target.value)} /></Field>
        <Field><input aria-label={t('web.catalog.bonusPercent')} title={t('web.catalog.bonusPercent')} type="number" min={0} max={100} step="0.01" className={field} value={bonusPercent} onChange={(e) => setBonusPercent(e.target.value)} /></Field>
        <Field><input aria-label={t('web.catalog.scientificName')} className={`${field} min-w-56`} maxLength={150} value={scientific} onChange={(e) => setScientific(e.target.value)} /></Field>
        <Field><input aria-label={t('web.catalog.barcode')} title={t('web.catalog.barcodeHint')} dir="ltr" className={field} pattern="\s*[0-9A-Za-z.\-]{4,40}\s*" maxLength={40} value={barcode} onChange={(e) => setBarcode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></Field>
        <Field><input aria-label={t('web.catalog.packSize')} className={field} maxLength={60} value={packSize} onChange={(e) => setPackSize(e.target.value)} /></Field>
        <Field><input aria-label={t('web.catalog.manufacturer')} className={field} maxLength={100} value={maker} onChange={(e) => setMaker(e.target.value)} /></Field>
        <label className="flex items-center gap-1">
          {t('web.catalog.expiry')}
          <input type="date" className={field} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </label>
        <span className="text-xs text-slate-500" title={t('web.catalog.stockHint')}>{t('web.catalog.stockInWarehouses')}</span>
        <label className="flex items-center gap-1">
          {t('web.catalog.photo')}
          <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={t('web.catalog.photo')} onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </label>
        {product?.photoKey && (
          <>
            <img src={admin.productPhotoUrl(product.photoKey)} alt={product.name} className="h-12 w-12 rounded border bg-slate-100 object-contain" />
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={dropPhoto} onChange={(e) => setDropPhoto(e.target.checked)} />
              {t('web.catalog.removePhoto')}
            </label>
          </>
        )}
        <Field wide><input aria-label={t('web.catalog.notes')} className={`${field} min-w-56 flex-1`} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.catalog.unit')} required className={field} value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="">{t('web.catalog.unit')}</option>
          {[...productUnits, ...(unit && !productUnits.includes(unit as ProductUnit) ? [unit] : [])].map((u) => (
            <option key={u} value={u}>{productUnits.includes(u as ProductUnit) ? t(`web.unit.${u}` as TextKey) : u}</option>
          ))}
        </select></Field>
        <Field><select aria-label={t('web.catalog.currency')} className={field} value={currency} onChange={(e) => setCurrency(e.target.value as 'IQD' | 'USD')}>
          <option value="IQD">IQD</option>
          <option value="USD">USD</option>
        </select></Field>
        <Field problem={priceProblem}><input aria-label={t('web.catalog.basePrice')} required inputMode="decimal" className={field} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field><select aria-label={t('web.catalog.status')} className={field} value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}>
          <option value="active">{t('web.catalog.active')}</option>
          <option value="inactive">{t('web.catalog.inactive')}</option>
        </select></Field>
        <button type="submit" className="rounded border px-3 py-1" disabled={action.busy || !name.trim() || !unit.trim() || parsedPrice.problem !== undefined || !code.trim()} onClick={() => (saveNext.current = false)}>
          {t('web.catalog.save')}
        </button>
        {!product && (
          <button
            type="button"
            className="rounded border border-slate-800 bg-slate-800 px-3 py-1 text-white disabled:opacity-50"
            disabled={action.busy || !name.trim() || !unit.trim() || parsedPrice.problem !== undefined || !code.trim()}
            onClick={() => {
              saveNext.current = true
              formRef.current?.requestSubmit()
            }}
          >
            {t('web.catalog.saveAndNew')}
          </button>
        )}
        <button type="button" className="rounded border px-3 py-1" onClick={() => onDone()}>
          {t('web.customers.closeHours')}
        </button>
      </div>
    </form>
  )
}

function CityPrices({ admin, product, canManage }: { admin: AdminApi; product: Product; canManage: boolean }) {
  const prices = useLoad(useCallback(() => admin.cityPrices(product.id), [admin, product.id]))
  const cities = useLoad(useCallback(() => (canManage ? admin.places(null) : Promise.resolve([] as Place[])), [admin, canManage]))
  const action = useAction(prices.reload)
  const [city, setCity] = useState('')
  const [price, setPrice] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const parsed = parseMoney(price, product.currency)
  const priceProblem = price.trim() !== '' && parsed.problem ? t(moneyProblemKey(parsed.problem), { currency: product.currency }) : null

  function add(e: FormEvent) {
    e.preventDefault()
    if (!city || parsed.problem) return
    void action.run(async () => {
      await admin.createCityPrice(product.id, { cityId: city, price: parsed.value, validFrom: from || null, validTo: to || null })
      setPrice('')
    })
  }

  async function end(row: CityPrice) {
    const day = await askLastDay(t('web.catalog.endPriceFor', { target: row.cityName }), row.cityName)
    if (day) void action.run(() => admin.endCityPrice(row.id, day))
  }

  const error = action.error ?? prices.error
  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{t('web.catalog.cityPricesFor', { code: product.code })}</h3>
      <p className="text-slate-600">{t('web.catalog.cityHint')}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {prices.data?.length === 0 && <p className="text-slate-600">{t('web.catalog.noCityPrices')}</p>}
      {prices.data && prices.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr className="border-b">
              <th className="py-1">{t('web.catalog.city')}</th>
              <th>{t('web.catalog.price')}</th>
              <th>{t('web.catalog.from')}</th>
              <th>{t('web.catalog.to')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {prices.data.map((r) => (
              <tr key={r.id} className="border-b">
                <td className="py-1">{r.cityName}</td>
                <td>
                  {money(r.price)} {product.currency}
                </td>
                <td>{r.validFrom}</td>
                <td>{r.validTo ?? t('web.catalog.open')}</td>
                <td className="text-end">
                  {canManage && (
                    <button className="rounded border px-2 py-1" aria-label={t('web.catalog.endPriceFor', { target: r.cityName })} disabled={action.busy} onClick={() => end(r)}>
                      {t('web.catalog.endRule')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {canManage && (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2">
          <Field><select aria-label={t('web.catalog.city')} className="rounded border px-2 py-1" value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">{t('web.catalog.chooseCity')}</option>
            {(cities.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select></Field>
          <Field problem={priceProblem}><input aria-label={t('web.catalog.price')} inputMode="decimal" className="w-32 rounded border px-2 py-1" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field><input aria-label={t('web.catalog.from')} type="date" className="rounded border px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field><input aria-label={t('web.catalog.to')} type="date" className="rounded border px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <button type="submit" className="rounded border px-3 py-1" disabled={action.busy || !city || parsed.problem !== undefined}>
            {t('web.catalog.addRule')}
          </button>
        </form>
      )}
    </div>
  )
}

const discountText = (d: { kind: 'percent' | 'amount'; value: number }) => (d.kind === 'percent' ? `-${money(d.value)}%` : `-${money(d.value)}`)

// What one customer pays on a day as the server works it out (general or city price, then the discounts), and the customer's discounts.
function CustomerPrices({ admin, canManage }: { admin: AdminApi; canManage: boolean }) {
  const customers = useLoad(useCallback(() => admin.customers(), [admin]))
  const [customer, setCustomer] = useState('')
  const [day, setDay] = useState('')
  const prices = useLoad(
    useCallback(() => (customer ? admin.customerPrices(customer, day || new Date().toISOString().slice(0, 10)) : Promise.resolve(null)), [admin, customer, day]),
  )
  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{t('web.catalog.checkTitle')}</h3>
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.catalog.customer')} className="rounded border px-2 py-1" value={customer} onChange={(e) => setCustomer(e.target.value)}>
          <option value="">{t('web.catalog.chooseCustomer')}</option>
          {(customers.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.name}
            </option>
          ))}
        </select></Field>
        <Field><input aria-label={t('web.catalog.checkDate')} type="date" className="rounded border px-2 py-1" value={day} onChange={(e) => setDay(e.target.value)} /></Field>
      </div>
      {prices.error && <p role="alert" className="text-red-700">{prices.error}</p>}
      {prices.data && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr className="border-b">
              <th className="py-1">{t('web.catalog.code')}</th>
              <th>{t('web.catalog.name')}</th>
              <th>{t('web.catalog.listPrice')}</th>
              <th>{t('web.catalog.discounts')}</th>
              <th>{t('web.catalog.finalPrice')}</th>
            </tr>
          </thead>
          <tbody>
            {prices.data.map((p) => (
              <tr key={p.productId} className="border-b">
                <td className="py-1">{p.code}</td>
                <td>{p.name}</td>
                <td>
                  {money(p.listPrice)} {p.currency} ({t(`web.catalog.source.${p.listSource}` as TextKey)})
                </td>
                <td>{p.discounts.map(discountText).join(' ')}</td>
                <td className="font-semibold">
                  {money(p.price)} {p.currency} / {unitLabel(p.unit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {customer && <CustomerDiscounts key={customer} admin={admin} customerId={customer} canManage={canManage} onChanged={prices.reload} />}
    </div>
  )
}

export function CustomerDiscounts({ admin, customerId, canManage, onChanged }: { admin: AdminApi; customerId: string; canManage: boolean; onChanged: () => void }) {
  const discounts = useLoad(useCallback(() => admin.discounts(customerId), [admin, customerId]))
  const products = useLoad(useCallback(() => (canManage ? admin.products(false) : Promise.resolve([] as Product[])), [admin, canManage]))
  const action = useAction(() => {
    discounts.reload()
    onChanged()
  })
  const [product, setProduct] = useState('')
  const [kind, setKind] = useState<'percent' | 'amount'>('percent')
  const [value, setValue] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  // An amount is in the currency of one product, so it needs a product.
  const effectiveKind = product ? kind : 'percent'
  // A percentage is a plain number; an amount is money in the currency of its product: 10.440 is ten thousand four hundred and forty dinars, and dinars have no fraction (5.69).
  const currency = (products.data ?? []).find((p) => p.id === product)?.currency ?? 'IQD'
  const parsed = effectiveKind === 'amount' ? parseMoney(value, currency) : { value: Number(value) }
  const valueProblem = effectiveKind === 'amount' && value.trim() !== '' && parsed.problem ? t(moneyProblemKey(parsed.problem), { currency }) : null
  const valid = value !== '' && parsed.problem === undefined && Number.isFinite(parsed.value)

  function add(e: FormEvent) {
    e.preventDefault()
    if (!valid) return
    void action.run(async () => {
      await admin.createDiscount(customerId, { productId: product || null, kind: effectiveKind, value: parsed.value!, validFrom: from || null, validTo: to || null })
      setValue('')
    })
  }

  async function end(d: CustomerDiscount) {
    const day = await askLastDay(t('web.catalog.endDiscountFor', { value: discountText(d) }), discountText(d))
    if (day) void action.run(() => admin.endDiscount(d.id, day))
  }

  const error = action.error ?? discounts.error
  return (
    <div className="space-y-2 border-t pt-2">
      <h4 className="font-semibold">{t('web.catalog.discounts')}</h4>
      <p className="text-slate-600">{t('web.catalog.discountHint')}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {discounts.data?.length === 0 && <p className="text-slate-600">{t('web.catalog.noDiscounts')}</p>}
      {discounts.data?.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center gap-3 border-b py-1">
          <span className="min-w-24 font-semibold">{discountText(d)}</span>
          <span>{d.productCode ?? t('web.catalog.allProducts')}</span>
          <span>
            {d.validFrom} → {d.validTo ?? t('web.catalog.open')}
          </span>
          {canManage && (
            <button className="rounded border px-2 py-1" aria-label={t('web.catalog.endDiscountFor', { value: discountText(d) })} disabled={action.busy} onClick={() => end(d)}>
              {t('web.catalog.endRule')}
            </button>
          )}
        </div>
      ))}
      {canManage && (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2">
          <Field><select aria-label={t('web.catalog.product')} className="rounded border px-2 py-1" value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="">{t('web.catalog.allProducts')}</option>
            {(products.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select></Field>
          <Field><select aria-label={t('web.catalog.discountKind')} className="rounded border px-2 py-1" value={effectiveKind} disabled={!product} onChange={(e) => setKind(e.target.value as 'percent' | 'amount')}>
            <option value="percent">{t('web.catalog.percent')}</option>
            <option value="amount">{t('web.catalog.amount')}</option>
          </select></Field>
          <Field problem={valueProblem}><input aria-label={t('web.catalog.value')} inputMode="decimal" className="w-28 rounded border px-2 py-1" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
          <Field><input aria-label={t('web.catalog.from')} type="date" className="rounded border px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field><input aria-label={t('web.catalog.to')} type="date" className="rounded border px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <button type="submit" className="rounded border px-3 py-1" disabled={action.busy || !valid}>
            {t('web.catalog.addDiscount')}
          </button>
        </form>
      )}
    </div>
  )
}
