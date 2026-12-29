import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, SalesDetail } from '../api/admin.ts'
import { SalesDetailReport } from './SalesDetailReport.tsx'

const filter = { from: '2026-12-01', to: '2026-12-29', regionId: '', teamId: '', customerType: '' }
const report = (currency: 'IQD' | 'USD' = 'IQD'): SalesDetail => ({
  from: filter.from, to: filter.to, currency,
  days: [{ day: '2026-12-01', orders: 2, amount: 1000 }],
  products: [{ id: 'p1', code: 'P1', name: 'Syrup', quantity: 3, orders: 2, amount: 900 }],
  customers: [{ id: 'c1', code: 'C-1', name: 'Shifa', quantity: 3, orders: 2, amount: 900 }],
  invoices: [{ orderId: 'o1', invoice: 'INV-1', orderNumber: 'O-1', day: '2026-12-01', customerName: 'Shifa', seller: 'rep@t1', total: 1000 }],
})

describe('sales day by day, top products and customers, with the invoices (step 5.174)', () => {
  it('offers a product filter only to who may read products, and downloads the invoices', async () => {
    const user = userEvent.setup()
    const salesDetail = vi.fn(async () => report())
    const products = vi.fn(async () => [{ id: 'p1', code: 'P1', name: 'Syrup' }])
    render(<SalesDetailReport admin={{ salesDetail, products } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('Syrup')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Best-selling products' })).getByText('Syrup')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: 'Customers who bought the most' })).getByText('Shifa')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Product' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Download the invoices' }))
    expect(salesDetail).toHaveBeenLastCalledWith(expect.objectContaining({ currency: 'IQD', productId: '' }))
  })

  it('has no product filter without the right to read them, and switches currency', async () => {
    const user = userEvent.setup()
    const salesDetail = vi.fn(async (f: { currency: string }) => report(f.currency as 'IQD' | 'USD'))
    render(<SalesDetailReport admin={{ salesDetail, products: async () => [] } as unknown as AdminApi} filter={filter} />)
    await screen.findByText('Syrup')
    expect(screen.queryByRole('combobox', { name: 'Product' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'USD')
    expect(salesDetail).toHaveBeenLastCalledWith(expect.objectContaining({ currency: 'USD' }))
  })

  it('says there is nothing for days with no sale', async () => {
    const salesDetail = vi.fn(async () => ({ ...report(), days: [], products: [], customers: [], invoices: [] }))
    render(<SalesDetailReport admin={{ salesDetail, products: async () => [] } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('No data in this period.')).toBeInTheDocument()
  })
})
