import { useCallback, useState } from 'react'
import { can, Permissions, type AdminApi, type Me, type PurchaseOrderDetail } from '../api/admin.ts'
import { GoodsReceiptForm, GoodsReceipts } from '../components/GoodsReceipts.tsx'
import { money } from '../components/money.ts'
import { PageHead } from '../components/PageHead.tsx'
import { Figures, TabbedView } from '../components/Planned.tsx'
import { ProductCosts } from '../components/ProductCosts.tsx'
import { PurchaseOrderForm, PurchaseOrders } from '../components/PurchaseOrders.tsx'
import { LoadFailed } from '../components/states.tsx'
import { SupplierBillForm, SupplierBills } from '../components/SupplierBills.tsx'
import { SupplierReturnForm, SupplierReturns } from '../components/SupplierReturns.tsx'
import { Suppliers } from '../components/Suppliers.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t } from '../i18n.ts'

type Task = { form: 'order'; order: PurchaseOrderDetail | null } | { form: 'receipt'; orderId: string | null } | { form: 'bill' } | { form: 'return'; receiptId: string | null }

/** Purchasing and suppliers (plan steps 5.151-5.157, docs/ERP-DESIGN.md). Every long form is a page of its own; after saving the list it belongs to is shown. */
export function PurchasingPage({ admin, me, startNew = false }: { admin: AdminApi; me: Me; startNew?: boolean }) {
  const [tab, setTab] = useState('orders')
  const [task, setTask] = useState<Task | null>(startNew && can(me, ...Permissions.managePurchasing) ? { form: 'order', order: null } : null)
  const [message, setMessage] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const prices = can(me, ...Permissions.purchasePrices)
  const summary = useLoad(useCallback(async () => {
    void version
    const [counts, payables] = await Promise.all([admin.purchasingSummary(), prices ? admin.payables() : null])
    return { counts, payables }
  }, [admin, prices, version]))
  const start = (next: Task) => { setMessage(null); setTask(next) }
  const back = () => setTask(null)
  const changed = () => setVersion((v) => v + 1)
  const saved = (goTo: string) => (text: string) => { setTask(null); setTab(goTo); setMessage(text); changed() }
  if (task) {
    return (
      <div className="p-6">
        {task.form === 'order' && <PurchaseOrderForm admin={admin} order={task.order} onDone={saved('orders')} onBack={back} />}
        {task.form === 'receipt' && <GoodsReceiptForm admin={admin} orderId={task.orderId} onDone={saved('receipts')} onBack={back} />}
        {task.form === 'bill' && <SupplierBillForm admin={admin} onDone={saved('bills')} onBack={back} />}
        {task.form === 'return' && <SupplierReturnForm admin={admin} receiptId={task.receiptId} onDone={saved('bills')} onBack={back} />}
      </div>
    )
  }
  const counts = summary.data?.counts
  const week = summary.data?.payables?.filter((p) => p.overdue + p.dueThisWeek > 0) ?? []
  const tabs = [
    { id: 'orders', label: t('web.soon.tabPo') }, { id: 'suppliers', label: t('web.soon.tabSuppliers') }, { id: 'receipts', label: t('web.soon.tabGrn') },
    ...(prices ? [{ id: 'bills', label: t('web.soon.tabBills') }] : []), ...(can(me, ...Permissions.costs) ? [{ id: 'costs', label: t('web.buy.tabCosts') }] : []),
  ]
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.tab.purchasing')} note={t('web.buy.pageNote')} />
      {message && <p role="status" className="tile text-sm text-green-800">{message}</p>}
      {summary.error && <LoadFailed message={summary.error} onRetry={summary.reload} />}
      {counts && <Figures items={[
        { label: t('web.soon.activeSuppliers'), value: counts.activeSuppliers }, { label: t('web.soon.openPo'), value: counts.openOrders }, { label: t('web.buy.status.submitted'), value: counts.awaitingApproval }, { label: t('web.soon.awaitingGrn'), value: counts.awaitingGoods },
        ...(prices ? [{ label: t('web.soon.payablesWeek'), value: week.length === 0 ? '0' : <span className="flex flex-col">{week.map((p) => <span key={p.currency}>{money(p.overdue + p.dueThisWeek, p.currency)}</span>)}</span> }] : []),
      ]} />}
      <TabbedView name="purchasing" label={t('web.tab.purchasing')} value={tab} onChange={(id) => { setTab(id); setMessage(null) }} items={tabs}>
        {tab === 'orders' && <PurchaseOrders admin={admin} me={me} onNew={() => start({ form: 'order', order: null })} onEdit={(order) => start({ form: 'order', order })} onReceive={(orderId) => start({ form: 'receipt', orderId })} onChanged={changed} />}
        {tab === 'suppliers' && <Suppliers admin={admin} me={me} onChanged={changed} />}
        {tab === 'receipts' && <GoodsReceipts admin={admin} me={me} onNew={() => start({ form: 'receipt', orderId: null })} onReturn={(receiptId) => start({ form: 'return', receiptId })} onChanged={changed} />}
        {tab === 'bills' && <>
          <SupplierBills admin={admin} me={me} onNew={() => start({ form: 'bill' })} onChanged={changed} />
          <SupplierReturns admin={admin} me={me} onNew={() => start({ form: 'return', receiptId: null })} onChanged={changed} />
        </>}
        {tab === 'costs' && <ProductCosts admin={admin} me={me} />}
      </TabbedView>
    </section>
  )
}
