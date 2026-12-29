import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Customer, OrderDraft, Warehouse } from '../api/admin.ts'
import { NewOrderForm } from './OrdersPage.tsx'

const customers = [{ id: 'c1', code: 'C-1', name: 'Shifa', approvalStatus: 'approved' }] as Customer[]
const warehouse = { id: 'w1', code: 'W1', name: 'Main', kind: 'company', isDefault: true } as Warehouse
const draft: OrderDraft = { id: 'd1', customerId: 'c1', customerCode: 'C-1', customerName: 'Shifa', body: { warehouseId: 'w1', note: null, lines: [{ productId: 'p1', quantity: 2 }] }, updatedAt: '2026-12-29T08:00:00Z' }

describe('orders not sent yet, kept on the server (step 5.173)', () => {
  it('continues a draft: fills the customer, warehouse and lines back in', async () => {
    const user = userEvent.setup()
    const admin = {
      customers: async () => customers, warehousesForOrder: async () => [warehouse], customerPrices: async () => [{ productId: 'p1', code: 'P1', name: 'Syrup', price: 60, currency: 'IQD', available: true }],
      orderDrafts: async () => [draft], suggestedOrder: async () => null,
    } as unknown as AdminApi
    render(<NewOrderForm admin={admin} onPlaced={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Continue the draft of Shifa' }))
    expect(await screen.findByRole('combobox', { name: 'Customer' })).toHaveValue('c1')
    expect(screen.getByText((_, el) => el?.tagName === 'TD' && el.textContent === 'P1 · Syrup')).toBeInTheDocument()
  })

  it('deletes a draft', async () => {
    const user = userEvent.setup()
    const deleteOrderDraft = vi.fn(async () => undefined)
    const admin = { customers: async () => [], warehousesForOrder: async () => [], customerPrices: async () => [], orderDrafts: async () => [draft], deleteOrderDraft, suggestedOrder: async () => null } as unknown as AdminApi
    render(<NewOrderForm admin={admin} onPlaced={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Delete the draft of Shifa' }))
    expect(deleteOrderDraft).toHaveBeenCalledWith('d1')
  })

  it('saves the lines being written as a new draft', async () => {
    const user = userEvent.setup()
    const saveOrderDraft = vi.fn(async () => undefined)
    const admin = {
      customers: async () => customers, warehousesForOrder: async () => [warehouse], customerPrices: async () => [{ productId: 'p1', code: 'P1', name: 'Syrup', price: 60, currency: 'IQD', available: true }],
      orderDrafts: async () => [], saveOrderDraft, suggestedOrder: async () => null,
    } as unknown as AdminApi
    render(<NewOrderForm admin={admin} onPlaced={() => {}} />)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Customer' }), 'c1')
    await user.selectOptions(await screen.findByLabelText('Product'), await screen.findByRole('option', { name: /Syrup/ }))
    await user.type(screen.getByLabelText('Quantity'), '1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.click(screen.getByRole('button', { name: 'Keep as a draft' }))
    expect(saveOrderDraft).toHaveBeenCalledWith(expect.any(String), 'c1', { warehouseId: 'w1', note: null, lines: [{ productId: 'p1', quantity: 1 }] })
  })
})
