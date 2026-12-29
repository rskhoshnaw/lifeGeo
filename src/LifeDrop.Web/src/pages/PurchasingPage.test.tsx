import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, type AdminApi, type Me, type PurchaseOrder, type PurchaseOrderDetail } from '../api/admin.ts'
import { SupplierPayables } from '../components/SupplierPayables.tsx'
import { PurchasingPage } from './PurchasingPage.tsx'

// Steps 5.151-5.157: suppliers, purchase orders, receipts, bills, returns, costs and payments of suppliers.
const today = iraqToday()
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me
const finance = me('purchasing.read', 'purchasing.manage', 'purchasing.bills', 'finance.approve', 'finance.manage', 'costs.read')
const worker = me('purchasing.read', 'purchasing.receive')
const supplier = { id: 's1', name: 'Medica', phone: null, city: null, address: null, taxNumber: null, paymentDays: 30, currency: 'USD', note: null, isActive: true, balanceIqd: 0, balanceUsd: 250 }
const order = (over: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  id: 'o1', seq: 1, number: 'PO-2026-00001', supplierId: 's1', supplierName: 'Medica', warehouseId: 'w1', warehouseName: 'Main', currency: 'USD', date: today, expectedDate: null, status: 'submitted', total: 100, ordered: 100, received: 0, note: null, version: 3,
  createdBy: 'c@t1', approvedBy: null, approvedAt: null, ...over,
})
const detail = (over: Partial<PurchaseOrder> = {}): PurchaseOrderDetail => ({
  order: order(over), events: [{ action: 'created', note: null, actor: 'c@t1', at: '2026-12-28T08:00:00Z' }],
  items: [{ id: 'i1', productId: 'p1', productCode: 'P-1', productName: 'Vitamin', unit: 'box', tracksExpiry: true, quantity: 100, received: 0, unitPrice: over.total === null ? null : 1 }, { id: 'i2', productId: 'p2', productCode: 'P-2', productName: 'Gloves', unit: 'box', tracksExpiry: false, quantity: 10, received: 10, unitPrice: 2 }],
})
const receipt = { id: 'r1', seq: 1, number: 'GR-2026-00001', orderId: 'o1', orderNumber: 'PO-2026-00001', supplierName: 'Medica', warehouseId: 'w1', warehouseName: 'Main', date: today, deliveryNote: null, note: null, quantity: 60, damaged: 5, createdBy: null, reversesId: null, reversedById: null }
const billable = { receiptItemId: 'ri1', receiptId: 'r1', receiptNumber: 'GR-2026-00001', receiptDate: today, orderNumber: 'PO-2026-00001', currency: 'USD', productId: 'p1', productCode: 'P-1', productName: 'Vitamin', unit: 'box', batch: 'L1', received: 65, billable: 60, orderPrice: 1.125 }

function api(over: Partial<AdminApi> = {}) {
  return {
    purchasingSummary: vi.fn(async () => ({ activeSuppliers: 1, openOrders: 2, awaitingApproval: 3, awaitingGoods: 4 })), payables: vi.fn(async () => [{ currency: 'USD', owed: 250, credit: 0, overdue: 40, dueThisWeek: 10 }]),
    purchasingOptions: vi.fn(async () => ({ warehouses: [{ id: 'w1', name: 'Main', mayReceive: true }], products: [{ id: 'p1', code: 'P-1', name: 'Vitamin', unit: 'box', tracksExpiry: true }, { id: 'p2', code: 'P-2', name: 'Gloves', unit: 'box', tracksExpiry: false }] })),
    suppliers: vi.fn(async () => [supplier]), purchaseOrders: vi.fn(async () => [order()]), purchaseOrder: vi.fn(async () => detail()), goodsReceipts: vi.fn(async () => [receipt]), supplierBills: vi.fn(async () => []), supplierReturns: vi.fn(async () => []), productCosts: vi.fn(async () => []),
    savePurchaseOrder: vi.fn(async () => {}), setPurchaseStatus: vi.fn(async () => {}), receiveGoods: vi.fn(async () => {}), saveSupplier: vi.fn(async () => {}), billableGoods: vi.fn(async () => [billable]), createSupplierBill: vi.fn(async () => {}), ...over,
  } as unknown as AdminApi
}
const show = (admin: AdminApi, user = finance) => render(<PurchasingPage admin={admin} me={user} />)
const tab = (name: string) => userEvent.click(screen.getByRole('tab', { name }))

describe('purchasing', () => {
  it('shows the counts and what is to be paid, and no money to whoever may not see prices', async () => {
    const { unmount } = show(api())
    expect((await screen.findByText('To pay this week')).parentElement).toHaveTextContent('50 USD')
    expect(await screen.findByRole('columnheader', { name: 'Total' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Bills and returns' })).toBeInTheDocument()
    unmount()
    const admin = api({ purchaseOrders: vi.fn(async () => [order({ total: null })]) })
    show(admin, worker)
    expect(await screen.findByText('PO-2026-00001')).toBeInTheDocument()
    for (const name of ['Total']) expect(screen.queryByRole('columnheader', { name })).not.toBeInTheDocument()
    expect(screen.queryByText('To pay this week')).not.toBeInTheDocument()
    for (const name of ['Bills and returns', 'Cost of the goods']) expect(screen.queryByRole('tab', { name })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New purchase order' })).not.toBeInTheDocument()
    expect(admin.payables).not.toHaveBeenCalled()
  })

  it('writes an order: line totals, a small dollar price, the supplier\'s currency', async () => {
    const admin = api()
    show(admin)
    await userEvent.click(await screen.findByRole('button', { name: 'New purchase order' }))
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Supplier' }), 's1')
    expect(screen.getByLabelText('Currency')).toHaveValue('USD')
    expect(screen.getByLabelText('Goes to warehouse')).toHaveValue('w1')   // the only one
    await userEvent.selectOptions(screen.getByLabelText('Product, line 1'), 'p1')
    await userEvent.type(screen.getByLabelText('Quantity, line 1'), '1000')
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Purchase price, line 1'), '0.125')
    expect(screen.getAllByText(/125 USD/)).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Add line' }))
    expect(save).toBeDisabled()
    expect(within(screen.getByLabelText('Product, line 2')).queryByRole('option', { name: /Vitamin/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 2' }))
    await userEvent.click(save)
    expect(admin.savePurchaseOrder).toHaveBeenCalledWith(expect.objectContaining({ version: null, supplierId: 's1', warehouseId: 'w1', currency: 'USD', date: today, expectedDate: null, items: [{ productId: 'p1', quantity: 1000, unitPrice: 0.125 }] }))
    expect(await screen.findByRole('status')).toHaveTextContent('saved as a draft')
  })

  it('approves with one confirmation, rejects only with a reason and offers neither to others', async () => {
    const admin = api()
    const { unmount } = show(admin)
    await userEvent.click(await screen.findByRole('button', { name: 'PO-2026-00001' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }))
    const reason = await screen.findByLabelText('Why?')
    const asked = within(reason.closest('dialog')!)
    await userEvent.click(asked.getByRole('button', { name: 'Reject' }))
    expect(admin.setPurchaseStatus).not.toHaveBeenCalled()
    await userEvent.type(reason, 'Too dear')
    await userEvent.click(asked.getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(admin.setPurchaseStatus).toHaveBeenCalledWith('o1', 'rejected', 'Too dear', 3))
    unmount()
    show(api(), worker)
    await userEvent.click(await screen.findByRole('button', { name: 'PO-2026-00001' }))
    await screen.findByRole('table', { name: 'Goods' })
    for (const name of ['Approve', 'Reject', 'Cancel the order', 'Edit']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  })

  it('receives goods of an approved order in two batches and says why it cannot be saved', async () => {
    const admin = api({ purchaseOrders: vi.fn(async () => [order({ status: 'approved', total: null })]), purchaseOrder: vi.fn(async () => detail({ status: 'approved', total: null })) })
    show(admin, worker)
    await userEvent.click(await screen.findByRole('button', { name: 'PO-2026-00001' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Receive goods' }))
    expect(await screen.findByLabelText('Good, line 1 (Vitamin)')).toBeInTheDocument()
    expect(screen.queryByText('Gloves')).not.toBeInTheDocument()   // all of it came before
    const save = screen.getByRole('button', { name: 'Receive goods' })
    await userEvent.type(screen.getByLabelText('Good, line 1 (Vitamin)'), '60')
    expect(screen.getByRole('alert')).toHaveTextContent('needs a batch number and an expiry date')
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Batch number, line 1 (Vitamin)'), 'L1')
    await userEvent.type(screen.getByLabelText('Expiry date, line 1 (Vitamin)'), '2028-01-31')
    await userEvent.click(screen.getByRole('button', { name: 'Another batch of Vitamin' }))
    await userEvent.type(screen.getByLabelText('Damaged, line 2 (Vitamin)'), '41')
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('More than the 100')
    await userEvent.clear(screen.getByLabelText('Damaged, line 2 (Vitamin)'))
    await userEvent.click(save)
    expect(admin.receiveGoods).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'o1', items: [{ orderItemId: 'i1', batch: 'L1', expiry: '2028-01-31', quantity: 60, damaged: 0 }] }))
    expect(await screen.findByRole('status')).toHaveTextContent('in the stock')
  })

  it('books a bill against what came, marks another price and shows a refusal', async () => {
    const admin = api({ createSupplierBill: vi.fn(async () => { throw new ApiError(409, 'DUPLICATE_CODE') }) })
    show(admin)
    await userEvent.click(await screen.findByRole('tab', { name: 'Bills and returns' }))
    await userEvent.click(screen.getByRole('button', { name: 'New supplier bill' }))
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Supplier' }), 's1')
    await userEvent.type(await screen.findByLabelText("Supplier's bill number"), 'INV-7')
    await userEvent.click(screen.getByRole('checkbox'))
    const price = screen.getByLabelText(/Price of the bill · Vitamin/)
    expect(price).toHaveValue('1.125')
    expect(screen.getByText(/^Total:/)).toHaveTextContent('67.5 USD')
    await userEvent.clear(price); await userEvent.type(price, '1.2')
    await userEvent.click(screen.getByRole('button', { name: 'Add a cost' }))
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Amount, line 1'), '30')
    expect(screen.getByText(/^Total:/)).toHaveTextContent('102 USD')
    await userEvent.click(save)
    expect(admin.createSupplierBill).toHaveBeenCalledWith(expect.objectContaining({ supplierNumber: 'INV-7', dueDate: null, currency: 'USD', items: [{ receiptItemId: 'ri1', quantity: 60, unitPrice: 1.2 }], costs: [{ kind: 'freight', receiptId: 'r1', amount: 30, note: null }] }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/already/i)
  })

  it('adds a supplier and checks a list of costs before it is saved', async () => {
    const setProductCosts = vi.fn(async ({ dryRun }: { dryRun: boolean }) => [{ line: 1, code: 'P-1', productId: 'p1', name: 'Vitamin', state: 'new' as const, quantity: 5, oldAverage: null, newAverage: 750, valueChange: dryRun ? 3750 : 3750 }])
    const admin = api({ setProductCosts: setProductCosts as unknown as AdminApi['setProductCosts'], productCosts: vi.fn(async () => [{ productId: 'p1', code: 'P-1', name: 'Vitamin', unit: 'box', quantity: 5, average: null, value: null, lastPurchase: null, lastPurchaseDate: null }]) })
    show(admin)
    await screen.findByText('Active suppliers')
    await tab('Suppliers')
    await userEvent.click(await screen.findByRole('button', { name: 'New supplier' }))
    await userEvent.type(screen.getByLabelText('Supplier name'), 'Nova')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(admin.saveSupplier).toHaveBeenCalledWith(expect.objectContaining({ name: 'Nova', paymentDays: null, currency: 'IQD' }), true)
    await tab('Cost of the goods')
    expect(await screen.findByText('Not known')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Type or import costs' }))
    expect(screen.getByRole('button', { name: 'Check first' })).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Costs'), '750')
    expect(screen.getByRole('button', { name: 'Save these costs' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Check first' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Save these costs' }))
    expect(setProductCosts.mock.calls.map((c) => c[0])).toEqual([true, false].map((dryRun) => expect.objectContaining({ dryRun, currency: 'IQD', rows: [{ code: 'P-1', cost: 750 }] })))
    expect(await screen.findByRole('status')).toHaveTextContent('The costs were saved.')
  })
})

describe('what we owe suppliers', () => {
  const bill = { id: 'b1', seq: 1, number: 'SB-2026-00001', supplierId: 's1', supplierName: 'Medica', supplierNumber: 'INV-7', date: today, dueDate: '2026-01-01', currency: 'USD', total: 100, remaining: 40.125, note: null, createdBy: null, reversesId: null, reversedById: null }
  const payment = { id: 'y1', seq: 1, number: 'SP-2026-00001', supplierId: 's1', supplierName: 'Medica', billNumber: null, accountName: 'Till', currency: 'IQD', amount: 15000, settledCurrency: 'USD', settledAmount: 10, date: today, reference: null, note: null, status: 'submitted' as const, decidedBy: null, decidedAt: null, decisionNote: null, createdBy: null, reversesId: null, reversedById: null }
  const accounts = [{ id: 'till', kind: 'cash', name: 'Till', institution: null, accountNumber: null, currency: 'IQD', glAccountId: 'g', glCode: '1101', isActive: true, balance: 20000, baseBalance: 20000 }]
  const debts = () => api({ supplierBills: vi.fn(async () => [bill]), supplierPayments: vi.fn(async () => [payment]), moneyAccounts: vi.fn(async () => accounts) as unknown as AdminApi['moneyAccounts'], createSupplierPayment: vi.fn(async () => {}), decideSupplierPayment: vi.fn(async () => {}) })

  it('asks for the payment of a bill from an account in another currency with both amounts', async () => {
    const admin = debts()
    render(<SupplierPayables admin={admin} me={finance} paying={false} onPaying={vi.fn()} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Pay bill SB-2026-00001' }))
    const form = within(screen.getByRole('dialog'))
    await userEvent.selectOptions(await form.findByLabelText('Paid from'), 'till')
    expect(form.getByLabelText('Debt that is paid with it (USD)')).toHaveValue('40.125')
    const send = form.getByRole('button', { name: 'Ask for approval' })
    expect(send).toBeDisabled()
    await userEvent.type(form.getByLabelText('Amount that leaves (IQD)'), '60,000')
    expect(form.getByRole('status')).toHaveTextContent('More than stands in this account')
    await userEvent.click(send)
    expect(admin.createSupplierPayment).toHaveBeenCalledWith(expect.objectContaining({ supplierId: 's1', billId: 'b1', accountId: 'till', amount: 60000, settledCurrency: 'USD', settledAmount: 40.125, date: today }))
    expect(await screen.findByText('The payment is waiting for approval.')).toBeInTheDocument()
  })

  it('approves a payment after a clear question; who may only read has no button', async () => {
    const admin = debts()
    const { unmount } = render(<SupplierPayables admin={admin} me={finance} paying={false} onPaying={vi.fn()} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Approve SP-2026-00001' }))
    const asked = within(await screen.findByRole('dialog'))
    expect(asked.getByText(/leaves Till for Medica/)).toBeInTheDocument()
    await userEvent.click(asked.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(admin.decideSupplierPayment).toHaveBeenCalledWith('y1', 'approved', null))
    unmount()
    render(<SupplierPayables admin={debts()} me={me('costs.read', 'purchasing.read')} paying={false} onPaying={vi.fn()} />)
    expect(await screen.findByText('SP-2026-00001')).toBeInTheDocument()
    for (const name of [/Approve/, /Pay bill/, /Pay a supplier/, /Cancel/]) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  })
})
