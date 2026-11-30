import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi } from '../api/admin.ts'
import { LapsedCustomers } from './LapsedCustomers.tsx'
import { NewOrderForm } from '../pages/OrdersPage.tsx'

describe('customers who have not ordered (step 5.88)', () => {
  it('lists them with the wait and asks again for another number of days; a failure is a quiet note', async () => {
    const lapsedCustomers = vi.fn().mockImplementation(async (days: number) => days === 30
      ? [{ id: 'c1', code: 'C-1', name: 'Azadi', city: 'Erbil', ownerEmail: 'rep@t1', lastOrderAt: '2026-09-01T08:00:00Z', daysSince: 40 }, { id: 'c2', code: 'C-2', name: 'New one', city: null, ownerEmail: null, lastOrderAt: null, daysSince: 31 }]
      : [])
    render(<LapsedCustomers admin={{ lapsedCustomers } as unknown as AdminApi} />)
    expect(await screen.findByText('C-1 · Azadi')).toBeInTheDocument()
    expect(screen.getByText('Never ordered')).toBeInTheDocument()
    expect(screen.getByText('40')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Days without an order' }), '60')
    expect(await screen.findByText('Every customer ordered within this time.')).toBeInTheDocument()
    expect(lapsedCustomers).toHaveBeenLastCalledWith(60)
  })

  it('says so quietly when the list cannot be loaded', async () => {
    render(<LapsedCustomers admin={{ lapsedCustomers: vi.fn().mockRejectedValue(new Error('x')) } as unknown as AdminApi} />)
    expect(await screen.findByText('The list could not be loaded now.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('a suggested order (step 5.89)', () => {
  it('adds the products of the last order or the frequent ones with their quantity, once, and only what can be priced', async () => {
    const price = (productId: string, code: string, available = true) => ({ productId, code, name: code, unit: 'box', currency: 'IQD', price: 1000, available })
    const admin = {
      customers: async () => [{ id: 'c1', code: 'C-1', name: 'Azadi', approvalStatus: 'approved' }],
      warehousesForOrder: async () => [{ id: 'w1', code: 'W1', name: 'Store', isDefault: true }],
      customerPrices: async () => [price('p1', 'P1'), price('p2', 'P2'), price('p4', 'P4', false)],
      suggestedOrder: vi.fn().mockResolvedValue({
        lastOrderAt: '2026-10-01T08:00:00Z',
        lastOrder: [{ productId: 'p1', code: 'P1', name: 'First', unit: 'box', quantity: 5, orders: 1 }, { productId: 'p2', code: 'P2', name: 'Second', unit: 'box', quantity: 2, orders: 1 }, { productId: 'p3', code: 'P3', name: 'Unpriced', unit: 'box', quantity: 1, orders: 1 }],
        frequent: [{ productId: 'p1', code: 'P1', name: 'First', unit: 'box', quantity: 5, orders: 3 }, { productId: 'p4', code: 'P4', name: 'Not available', unit: 'box', quantity: 1, orders: 2 }],
      }),
    } as unknown as AdminApi
    render(<NewOrderForm admin={admin} onPlaced={() => undefined} />)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Customer' }), 'c1')
    const last = await screen.findByRole('button', { name: 'Add the products of his last order' })
    await waitFor(() => expect(last).toBeEnabled())
    await userEvent.click(last)
    expect(await screen.findByText('P1 · P1')).toBeInTheDocument()
    expect(screen.getByText('P2 · P2')).toBeInTheDocument()
    expect(screen.queryByText('P3 · P3')).not.toBeInTheDocument()                      // it has no price now
    expect(screen.getByText(/5 × 1,000 IQD/)).toBeInTheDocument()                      // the quantity of the last time
    await userEvent.click(screen.getByRole('button', { name: 'Add what he orders often' }))
    expect(screen.getAllByText('P1 · P1')).toHaveLength(1)                             // nothing twice
    expect(screen.queryByText('P4 · P4')).not.toBeInTheDocument()                      // not available
  })
})
