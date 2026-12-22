import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi } from '../api/admin.ts'
import { LapsedCustomers } from './LapsedCustomers.tsx'
import { CustomerSegments } from './CustomerSegments.tsx'
import { StockShortages } from './StockShortages.tsx'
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

describe('customer classes (step 5.91)', () => {
  const seg = (id: string, code: string, segment: 'A' | 'B' | 'C' | 'none', priority: 'high' | 'normal' | 'low', suggestedPriority: 'high' | 'normal' | 'low') =>
    ({ id, code, name: `Name ${code}`, city: 'Erbil', segment, orders: segment === 'none' ? 0 : 3, lastOrderAt: null, priority, suggestedPriority })

  it('shows the counts, lists on request and changes only the priorities that differ, after confirmation', async () => {
    const customerSegments = vi.fn().mockResolvedValue([seg('1', 'C1', 'A', 'normal', 'high'), seg('2', 'C2', 'B', 'normal', 'normal'), seg('3', 'C3', 'none', 'normal', 'low'), seg('4', 'C4', 'A', 'high', 'high')])
    const setCustomerPriority = vi.fn().mockImplementation(async (r: { customerIds: string[] }) => ({ updated: r.customerIds.length }))
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<CustomerSegments admin={{ customerSegments, setCustomerPriority } as unknown as AdminApi} canPrioritise />)
    expect(await screen.findByText('A: 2 · B: 1 · C: 0 · No orders: 1')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show the list' }))
    expect(screen.getByText('C1 · Name C1')).toBeInTheDocument()
    const apply = screen.getByRole('button', { name: 'Set the suggested priority (2)' })           // C1 and C3 differ; C2 and C4 are right already
    await userEvent.click(apply)
    expect(setCustomerPriority).not.toHaveBeenCalled()                                           // declined
    await userEvent.click(apply)
    await waitFor(() => expect(setCustomerPriority).toHaveBeenCalledTimes(2))
    expect(setCustomerPriority).toHaveBeenCalledWith({ priority: 'high', customerIds: ['1'] })
    expect(setCustomerPriority).toHaveBeenCalledWith({ priority: 'low', customerIds: ['3'] })
    expect(await screen.findByRole('status')).toHaveTextContent('Priority changed for 2 customers.')
    expect(confirm).toHaveBeenCalledTimes(2)
  })

  it('has no apply button for someone who may not give priorities, and a quiet note on failure', async () => {
    const { unmount } = render(<CustomerSegments admin={{ customerSegments: vi.fn().mockResolvedValue([seg('1', 'C1', 'A', 'normal', 'high')]) } as unknown as AdminApi} canPrioritise={false} />)
    expect(await screen.findByText(/A: 1/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Set the suggested priority/ })).not.toBeInTheDocument()
    unmount()
    render(<CustomerSegments admin={{ customerSegments: vi.fn().mockRejectedValue(new Error('x')) } as unknown as AdminApi} canPrioritise />)
    expect(await screen.findByText('The classes could not be loaded now.')).toBeInTheDocument()
  })
})

describe('stock shortages (step 5.94)', () => {
  const summary = {
    days: 30,
    products: [{ productId: 'p1', code: 'P1', name: 'First', reports: 2, customers: 2, lastReportedAt: '2026-11-20T08:00:00Z' }],
    open: [
      { id: 's1', customerId: 'c1', customerCode: 'C-1', customerName: 'Azadi', productId: 'p1', productCode: 'P1', productName: 'First', note: 'out since Monday', reportedByEmail: 'rep@t1', createdAt: '2026-11-20T08:00:00Z' },
      { id: 's2', customerId: 'c2', customerCode: 'C-2', customerName: 'Shifa', productId: 'p1', productCode: 'P1', productName: 'First', note: null, reportedByEmail: null, createdAt: '2026-11-19T08:00:00Z' },
    ],
  }

  it('shows the products missing most often and the reports, marks one as solved and asks again for other days', async () => {
    const shortages = vi.fn().mockResolvedValue(summary)
    const resolveShortage = vi.fn().mockResolvedValue(undefined)
    render(<StockShortages admin={{ shortages, resolveShortage } as unknown as AdminApi} />)
    expect(await screen.findByText('out since Monday')).toBeInTheDocument()
    expect(screen.getAllByText('P1 · First')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Mark P1 at C-2 as solved' }))
    await waitFor(() => expect(resolveShortage).toHaveBeenCalledWith('s2'))
    await waitFor(() => expect(shortages).toHaveBeenCalledTimes(2))                              // the list is read again
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Days back' }), '90')
    await waitFor(() => expect(shortages).toHaveBeenLastCalledWith(90))
  })

  it('says so quietly when there is nothing or the reports cannot be loaded', async () => {
    const { unmount } = render(<StockShortages admin={{ shortages: vi.fn().mockResolvedValue({ days: 30, products: [], open: [] }) } as unknown as AdminApi} />)
    expect(await screen.findByText('No open report in this time.')).toBeInTheDocument()
    unmount()
    render(<StockShortages admin={{ shortages: vi.fn().mockRejectedValue(new Error('x')) } as unknown as AdminApi} />)
    expect(await screen.findByText('The reports could not be loaded now.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
