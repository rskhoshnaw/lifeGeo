import { useState } from 'react'
import { Banknote, Download, Factory, FileText, PackageCheck, Truck } from 'lucide-react'
import { word } from '../components/figures.ts'
import { SoonKpi } from '../components/KpiCard.tsx'
import { AddButton } from '../components/PageHead.tsx'
import { Block, SoonButton, SoonFields, SoonForm, SoonHead, SoonTable, type SoonField } from '../components/Planned.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { t, type TextKey } from '../i18n.ts'

type Form = 'order' | 'supplier' | 'receipt' | 'bill' | 'supplierReturn'
const forms: Record<Form, { fields: SoonField[]; lines?: string[] }> = {
  order: { fields: [{ name: 'supplier', type: 'select' }, { name: 'destination', type: 'select' }, { name: 'date', type: 'date' }, { name: 'expected', type: 'date' }, { name: 'currency', type: 'select' }, { name: 'terms', type: 'select' }, { name: 'note', type: 'area' }], lines: ['product', 'quantity', 'unitCost', 'total'] },
  supplier: { fields: [{ name: 'name' }, { name: 'phone' }, { name: 'city' }, { name: 'address' }, { name: 'currency', type: 'select' }, { name: 'terms', type: 'select' }, { name: 'note', type: 'area' }] },
  receipt: { fields: [{ name: 'orderNumber', type: 'select' }, { name: 'destination', type: 'select' }, { name: 'date', type: 'date' }, { name: 'note', type: 'area' }], lines: ['product', 'ordered', 'received', 'batch', 'expiry'] },
  bill: { fields: [{ name: 'supplier', type: 'select' }, { name: 'orderNumber', type: 'select' }, { name: 'billNumber' }, { name: 'date', type: 'date' }, { name: 'due', type: 'date' }, { name: 'total', type: 'number' }] },
  supplierReturn: { fields: [{ name: 'supplier', type: 'select' }, { name: 'warehouse', type: 'select' }, { name: 'date', type: 'date' }, { name: 'reason', type: 'area' }], lines: ['product', 'batch', 'quantity', 'total'] },
}
const views: { id: string; heads: string[]; filters: SoonField[]; add: Form[] }[] = [
  { id: 'orders', heads: ['number', 'date', 'supplier', 'destination', 'progress', 'total', 'status'], filters: [{ name: 'supplier', type: 'select' }, { name: 'status', type: 'select' }], add: ['order'] },
  { id: 'suppliers', heads: ['name', 'phone', 'city', 'terms', 'openOrders', 'balance', 'status'], filters: [{ name: 'name' }, { name: 'city', type: 'select' }], add: ['supplier'] },
  { id: 'receipts', heads: ['number', 'date', 'orderNumber', 'supplier', 'destination', 'received', 'status'], filters: [{ name: 'supplier', type: 'select' }, { name: 'destination', type: 'select' }], add: ['receipt'] },
  { id: 'bills', heads: ['billNumber', 'type', 'supplier', 'date', 'due', 'total', 'left', 'status'], filters: [{ name: 'supplier', type: 'select' }, { name: 'type', type: 'select' }], add: ['bill', 'supplierReturn'] },
]

// Purchasing and suppliers (design guide 4.8): the design only. Nothing of it exists on the server yet, so the page asks the server for nothing.
export function PurchasingPage() {
  const [tab, setTab] = useState('orders')
  const [form, setForm] = useState<Form | null>(null)
  const label = (id: string) => t(`web.purchasing.${id}` as TextKey)
  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.purchasing')} hint={t('web.purchasing.hint')} missing={t('web.purchasing.missing')}>
        <SoonButton label={t('web.purchasing.export')} icon={Download} />
      </SoonHead>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SoonKpi label={t('web.purchasing.kpiSuppliers')} icon={Factory} />
        <SoonKpi label={t('web.purchasing.kpiOpen')} icon={FileText} />
        <SoonKpi label={t('web.purchasing.kpiReceipt')} icon={Truck} />
        <SoonKpi label={t('web.purchasing.kpiDue')} icon={Banknote} />
      </div>
      <Tabs name="purchasing" label={t('web.tab.purchasing')} value={tab} onChange={setTab} items={views.map((v) => ({ id: v.id, label: label(v.id) }))} />
      {views.map((v) => (
        <TabPanel key={v.id} name="purchasing" id={v.id} active={tab === v.id}>
          <Block title={label(v.id)} hint={label(`${v.id}Hint`)} end={<div className="flex flex-wrap gap-2 text-sm">{v.add.map((f) => <AddButton key={f} label={label(`new.${f}`)} onClick={() => setForm(f)} />)}</div>}>
            <div className="space-y-4">
              <SoonFields fields={v.filters} />
              <SoonTable label={label(v.id)} heads={v.heads.map(word)} />
            </div>
          </Block>
        </TabPanel>
      ))}
      <p className="flex items-center gap-2 text-sm text-slate-600"><PackageCheck className="size-4 shrink-0" aria-hidden="true" />{t('web.purchasing.flow')}</p>
      {form && <SoonForm title={label(`new.${form}`)} {...forms[form]} onClose={() => setForm(null)} />}
    </section>
  )
}
