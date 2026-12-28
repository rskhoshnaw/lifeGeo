import { useState } from 'react'
import { Block, DeadFields, EmptyTable, Figures, NotYet, OpenForm, PlannedForm, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { forms, type FieldDef, type FormDef } from '../components/plannedForms.ts'
import { t, type TextKey } from '../i18n.ts'

const tabs: { id: string; label: TextKey }[] = [
  { id: 'orders', label: 'web.soon.tabPo' }, { id: 'suppliers', label: 'web.soon.tabSuppliers' }, { id: 'receipts', label: 'web.soon.tabGrn' }, { id: 'bills', label: 'web.soon.tabBills' },
]
const search: FieldDef = { label: 'web.action.search' }
const supplier: FieldDef = { label: 'web.soon.supplier', kind: 'select' }
const status: FieldDef = { label: 'web.payments.status', kind: 'select' }
const warehouse: FieldDef = { label: 'web.movements.warehouse', kind: 'select' }

// Purchasing and suppliers (design guide 4.8). Nothing of it exists on the server, so the page sends no request at all.
export function PurchasingPage() {
  const [tab, setTab] = useState('orders')
  const [form, setForm] = useState<FormDef | null>(null)
  if (form && form.sections.length > 1) return <PlannedForm form={form} onClose={() => setForm(null)} />
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.purchasing')} missing={t('web.soon.purchasing')}>
        <OpenForm form={forms.purchaseOrder} onOpen={setForm} main />
        <OpenForm form={forms.supplier} onOpen={setForm} />
        <OpenForm form={forms.goodsReceipt} onOpen={setForm} />
      </PlannedHead>
      <Figures items={(['web.soon.activeSuppliers', 'web.soon.openPo', 'web.soon.awaitingGrn', 'web.soon.payablesWeek'] as const).map((k) => ({ label: t(k) }))} />
      <TabbedView name="purchasing" label={t('web.tab.purchasing')} value={tab} onChange={setTab} items={tabs.map((x) => ({ id: x.id, label: t(x.label) }))}>
        {tab === 'orders' && (
          <Block title={t('web.soon.tabPo')} hint={t('web.soon.poHint')}>
            <DeadFields label={t('web.soon.filters')} fields={[search, supplier, warehouse, status]} />
            <EmptyTable label={t('web.soon.tabPo')} columns={['web.payments.number', 'web.payments.date', 'web.soon.supplier', 'web.soon.destination', 'web.soon.progress', 'web.orders.total', 'web.payments.status']} />
            <NotYet labels={[t('web.reports.download'), t('web.wholesaler.print')]} />
          </Block>
        )}
        {tab === 'suppliers' && (
          <Block title={t('web.soon.tabSuppliers')} hint={t('web.soon.suppliersHint')}>
            <DeadFields label={t('web.soon.filters')} fields={[search, { label: 'web.stock.city', kind: 'select' }]} />
            <EmptyTable label={t('web.soon.tabSuppliers')} columns={['web.soon.supplierName', 'web.wholesaler.phone', 'web.stock.city', 'web.soon.paymentTerms', 'web.soon.owedToSupplier', 'web.payments.status']} />
          </Block>
        )}
        {tab === 'receipts' && (
          <Block title={t('web.soon.tabGrn')} hint={t('web.soon.grnHint')}>
            <DeadFields label={t('web.soon.filters')} fields={[search, supplier, warehouse]} />
            <EmptyTable label={t('web.soon.tabGrn')} columns={['web.payments.number', 'web.payments.date', 'web.soon.po', 'web.soon.supplier', 'web.movements.warehouse', 'web.soon.receivedQty', 'web.payments.status']} />
          </Block>
        )}
        {tab === 'bills' && (
          <>
            <Block title={t('web.soon.bills')} hint={t('web.soon.billsHint')} end={<OpenForm form={forms.supplierBill} onOpen={setForm} />}>
              <EmptyTable label={t('web.soon.bills')} columns={['web.soon.billNumber', 'web.soon.supplier', 'web.soon.billDate', 'web.soon.dueDate', 'web.payments.amount', 'web.payments.status']} />
            </Block>
            <Block title={t('web.soon.supplierReturns')} hint={t('web.soon.supplierReturnsHint')} end={<OpenForm form={forms.supplierReturn} onOpen={setForm} />}>
              <EmptyTable label={t('web.soon.supplierReturns')} columns={['web.payments.number', 'web.payments.date', 'web.soon.supplier', 'web.movements.warehouse', 'web.returns.reason', 'web.payments.amount', 'web.payments.status']} />
            </Block>
          </>
        )}
      </TabbedView>
      {form && <PlannedForm form={form} onClose={() => setForm(null)} />}
    </section>
  )
}
