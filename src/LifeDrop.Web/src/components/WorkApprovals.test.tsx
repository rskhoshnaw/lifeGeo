import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, type AdminApi, type Me, type Order, type WarehouseStockRow, type WorkRequest, type WorkRule } from '../api/admin.ts'
import { answerAsk } from '../test-ask.ts'
import { ApprovalQueue } from './ApprovalQueue.tsx'
import { FinalizeOrder } from './FinalizeOrder.tsx'
import { WarehouseStock } from './WarehouseStock.tsx'
import { WorkApprovalList } from './WorkApprovals.tsx'
import { WorkRules } from './WorkRules.tsx'

const request = (over: Partial<WorkRequest> = {}): WorkRequest => ({
  id: 'r1', seq: 1, kind: 'order_discount', title: 'O-000001 · Shifa', amount: 80000, currency: 'IQD', reason: 'Good customer', status: 'submitted', requestedBy: 's@t1', requestedAt: '2026-12-01T08:00:00Z', decidedBy: null, decidedAt: null, note: null,
  orderId: 'o1', mine: false, mayDecide: true, percent: 20, from: null, to: null, action: null, date: null, lines: [], ...over,
})
const me = (permissions: string[], approves?: Me['approves']): Me => ({ id: 'm', email: 'm@t1', roles: [], permissions, approves })
const refused = () => new ApiError(409, 'APPROVAL_REQUIRED')

describe('approvals of daily work (step 5.170)', () => {
  it('approves and refuses with a reason, and lets somebody take back only his own', async () => {
    const admin = { workApprovals: vi.fn(async () => [request(), request({ id: 'r2', title: 'O-000002 · Nur', mine: true, mayDecide: false })]), decideWorkApproval: vi.fn(async () => {}), cancelWorkApproval: vi.fn(async () => {}) }
    const user = userEvent.setup()
    render(<WorkApprovalList admin={admin as unknown as AdminApi} kind="order_discount" title="Order discounts" onChanged={() => {}} />)
    const table = await screen.findByRole('table', { name: 'Order discounts' })
    expect(table.textContent!.replace(/[\u2066-\u2069]/g, '')).toContain('Discount 20% · total 80,000 IQD')
    expect(within(table).queryByRole('button', { name: 'Approve: O-000002 · Nur' })).toBeNull()
    await user.click(within(table).getByRole('button', { name: 'Take back: O-000002 · Nur' }))
    expect(admin.cancelWorkApproval).toHaveBeenCalledWith('r2')
    await user.click(await screen.findByRole('button', { name: 'Reject: O-000001 · Shifa' }))
    await answerAsk(['Too much'])
    expect(admin.decideWorkApproval).toHaveBeenCalledWith('r1', 'rejected', 'Too much')
    await user.click(await screen.findByRole('button', { name: 'Approve: O-000001 · Shifa' }))
    await answerAsk([])
    expect(admin.decideWorkApproval).toHaveBeenLastCalledWith('r1', 'approved', null)
  })

  it('puts what this person decides into the queue, and not his own requests', async () => {
    const admin = { workApprovals: async () => [request(), request({ id: 'r2', title: 'O-000002 · Nur', mine: true, mayDecide: false })] } as unknown as AdminApi
    const { unmount } = render(<ApprovalQueue admin={admin} me={me([], ['order_discount'])} pages={['approvals']} version={0} onOpen={() => {}} />)
    expect(await screen.findByText('O-000001 · Shifa')).toBeInTheDocument()
    expect(screen.queryByText('O-000002 · Nur')).toBeNull()
    unmount()
    const { container } = render(<ApprovalQueue admin={admin} me={me([])} pages={['approvals']} version={0} onOpen={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('offers to send a discount for approval when the server asks for one', async () => {
    const order = { id: 'o1', status: 'placed', currency: 'IQD', total: 100000, note: null, discountPercent: 0, items: [{ lineNo: 1, productId: 'p1', productCode: 'P1', productName: 'First', unit: 'box', quantity: 10, listPrice: 1, unitPrice: 1, lineTotal: 10, discounts: [], batchNumber: 'B', expiryDate: '2028-01-01' }] } as unknown as Order
    const admin = { finalizeOrder: vi.fn().mockRejectedValue(refused()), askWorkApproval: vi.fn(async () => {}) }
    const user = userEvent.setup()
    render(<FinalizeOrder admin={admin as unknown as AdminApi} order={order} onDone={() => {}} />)
    const percent = screen.getByRole('spinbutton', { name: /percent|discount/i })
    await user.clear(percent)
    await user.type(percent, '20')
    await user.click(screen.getByRole('button', { name: /finalize/i }))
    const box = within(await screen.findByRole('group', { name: 'This needs an approval' }))
    await user.type(box.getByRole('textbox'), 'Good customer')
    await user.click(box.getByRole('button', { name: 'Send for approval' }))
    expect(admin.askWorkApproval).toHaveBeenCalledWith({ id: expect.any(String), kind: 'order_discount', reason: 'Good customer', orderId: 'o1', finalize: { discountPercent: 20, paymentType: 'credit', lines: [{ lineNo: 1, bonus: 0, batchNumber: 'B', expiryDate: '2028-01-01' }] } })
    expect(await screen.findByRole('status')).toHaveTextContent('Sent.')
  })

  it('offers it for a count of the stock too, with the figure that was typed', async () => {
    const row = { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Erbil', cityId: null, cityName: null, productId: 'a', productCode: 'A', productName: 'Syrup', unit: 'box', quantity: 10, counted: true } as unknown as WarehouseStockRow
    const admin = { warehouseStock: async () => [row], setWarehouseStock: vi.fn().mockRejectedValue(refused()), askWorkApproval: vi.fn(async () => {}) }
    const user = userEvent.setup()
    render(<WarehouseStock admin={admin as unknown as AdminApi} canEdit />)
    await user.click(await screen.findByRole('button', { name: 'Stock of Erbil' }))
    const typed = screen.getByRole('spinbutton')
    await user.clear(typed)
    await user.type(typed, '7')
    await user.click(screen.getByRole('button', { name: /Save.*Syrup/ }))
    await user.click(await screen.findByRole('button', { name: 'Send for approval' }))
    expect(admin.askWorkApproval).toHaveBeenCalledWith({ id: expect.any(String), kind: 'stock_correction', reason: null, warehouseId: 'w1', productId: 'a', count: { quantity: 7 } })
  })

  it('sets who approves, from which value, and the start month; the finance manager only what is about money', async () => {
    const rule = (kind: WorkRule['kind'], over: Partial<WorkRule> = {}): WorkRule => ({ kind, required: false, above: null, roles: [], approvers: 1, mayApprove: false, updatedBy: null, updatedAt: null, ...over })
    const state = { rules: [rule('order_discount'), rule('unbatched_handover', { required: true })], roles: [{ id: 'f', name: 'FinanceManager' }, { id: 'w', name: 'WarehouseManager' }], plannedStart: null, accountingStarted: false }
    const admin = { workRules: async () => state, setWorkRule: vi.fn(async () => {}), setPlannedStart: vi.fn(async () => {}) }
    const user = userEvent.setup()
    const { unmount } = render(<WorkRules admin={admin as unknown as AdminApi} me={me(['user.manageroles'])} />)
    const discount = within(await screen.findByRole('form', { name: 'Order discounts' }))
    await user.click(discount.getByRole('checkbox', { name: 'An approval is needed' }))
    await user.type(discount.getByRole('textbox', { name: 'Only above (percent)' }), '5')
    await user.click(discount.getByRole('checkbox', { name: 'FinanceManager' }))
    await user.click(discount.getByRole('button', { name: 'Save' }))
    expect(admin.setWorkRule).toHaveBeenCalledWith('order_discount', { required: true, above: 5, roleIds: ['f'] })
    const goods = within(screen.getByRole('form', { name: 'Goods without a batch' }))
    expect(goods.queryByRole('checkbox', { name: 'An approval is needed' })).toBeNull()   // it always needs one
    await user.click(goods.getByRole('checkbox', { name: 'WarehouseManager' }))
    await user.click(goods.getByRole('button', { name: 'Save' }))
    expect(admin.setWorkRule).toHaveBeenLastCalledWith('unbatched_handover', { required: true, above: null, roleIds: ['w'] })
    const start = within(screen.getByRole('form', { name: 'Month the accounting starts' }))
    const month = (start.getAllByRole('option')[2] as HTMLOptionElement).value
    await user.selectOptions(start.getByRole('combobox'), month)
    await user.click(start.getByRole('button', { name: 'Save' }))
    expect(admin.setPlannedStart).toHaveBeenCalledWith(`${month}-01`)
    unmount()

    render(<WorkRules admin={admin as unknown as AdminApi} me={me(['finance.manage'])} />)
    expect(within(await screen.findByRole('form', { name: 'Order discounts' })).getByRole('button', { name: 'Save' })).toBeInTheDocument()
    expect(within(screen.getByRole('form', { name: 'Goods without a batch' })).queryByRole('button', { name: 'Save' })).toBeNull()
  })
})
