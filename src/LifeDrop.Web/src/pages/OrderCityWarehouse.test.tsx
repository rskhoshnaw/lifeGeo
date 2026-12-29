import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Customer, Warehouse } from '../api/admin.ts'
import { NewOrderForm } from './OrdersPage.tsx'

describe('the order form offers the warehouse of the customer\'s city (step 5.67)', () => {
  it('chooses it when a customer is picked, and asks the server again for another customer', async () => {
    const customers = vi.fn().mockResolvedValue([
      { id: 'c1', code: 'C1', name: 'In the north', approvalStatus: 'approved' },
      { id: 'c2', code: 'C2', name: 'In the south', approvalStatus: 'approved' },
    ] as Customer[])
    const north = { id: 'w1', code: 'W1', name: 'North', status: 'active', kind: 'company', isDefault: true } as Warehouse
    const south = { id: 'w2', code: 'W2', name: 'South', status: 'active', kind: 'company', isDefault: true } as Warehouse
    const warehousesForOrder = vi.fn().mockImplementation(async (customer?: string) => (customer === 'c1' ? [north] : customer === 'c2' ? [south] : []))
    const admin = { customers, warehousesForOrder, customerPrices: async () => [], orderDrafts: async () => [] } as unknown as AdminApi
    const user = userEvent.setup()
    render(<NewOrderForm admin={admin} onPlaced={() => {}} />)
    const warehouse = await screen.findByRole('combobox', { name: 'Warehouse' })
    expect(warehouse).toHaveValue('')   // no customer yet: nothing to choose
    await user.selectOptions(screen.getByRole('combobox', { name: 'Customer' }), 'c1')
    await vi.waitFor(() => expect(warehouse).toHaveValue('w1'))
    expect(warehousesForOrder).toHaveBeenCalledWith('c1')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Customer' }), 'c2')
    await vi.waitFor(() => expect(warehouse).toHaveValue('w2'))
  })

  // Step 5.101: the visitor chooses where the order goes (the warehouse of the city or a wholesaler), and then which one.
  it('first asks where the order goes and then lists only the warehouses or only the wholesalers', async () => {
    const customers = vi.fn().mockResolvedValue([{ id: 'c1', code: 'C1', name: 'Shifa', approvalStatus: 'approved' }] as Customer[])
    const city = { id: 'w1', code: 'W1', name: 'City store', status: 'active', kind: 'company', isDefault: true } as Warehouse
    const wholesalers = [
      { id: 'ww1', code: 'WW1', name: 'First wholesaler', status: 'active', kind: 'wholesaler' } as Warehouse,
      { id: 'ww2', code: 'WW2', name: 'Second wholesaler', status: 'active', kind: 'wholesaler' } as Warehouse,
    ]
    const admin = { customers, warehousesForOrder: async () => [city, ...wholesalers], customerPrices: async () => [], orderDrafts: async () => [] } as unknown as AdminApi
    const user = userEvent.setup()
    render(<NewOrderForm admin={admin} onPlaced={() => {}} />)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Customer' }), 'c1')
    const sendTo = await screen.findByRole('combobox', { name: 'Send the order to' })
    expect(sendTo).toHaveValue('company')
    const warehouse = screen.getByRole('combobox', { name: 'Warehouse' })
    await vi.waitFor(() => expect(warehouse).toHaveValue('w1'))                         // the warehouse of his city is chosen already
    expect(within(warehouse).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a warehouse…', 'W1 · City store'])
    await user.selectOptions(sendTo, 'wholesaler')
    const wholesaler = await screen.findByRole('combobox', { name: 'Wholesaler' })
    expect(wholesaler).toHaveValue('')                                                   // a wholesaler is always chosen by the visitor
    expect(within(wholesaler).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a wholesaler…', 'WW1 · First wholesaler', 'WW2 · Second wholesaler'])
    await user.selectOptions(wholesaler, 'ww2')
    expect(wholesaler).toHaveValue('ww2')
  })

  it('still shows the first choice when there is only one kind, starting on the one that exists', async () => {
    const customers = vi.fn().mockResolvedValue([{ id: 'c1', code: 'C1', name: 'Shifa', approvalStatus: 'approved' }] as Customer[])
    const only = { id: 'ww1', code: 'WW1', name: 'Only wholesaler', status: 'active', kind: 'wholesaler' } as Warehouse
    const admin = { customers, warehousesForOrder: async () => [only], customerPrices: async () => [], orderDrafts: async () => [] } as unknown as AdminApi
    const user = userEvent.setup()
    render(<NewOrderForm admin={admin} onPlaced={() => {}} />)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Customer' }), 'c1')
    expect(await screen.findByRole('combobox', { name: 'Wholesaler' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Send the order to' })).toHaveValue('wholesaler')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Send the order to' }), 'company')   // nothing of that kind: a hint, not a crash
    expect(await screen.findByText(/Nothing of this kind is available/)).toBeInTheDocument()
  })
})
