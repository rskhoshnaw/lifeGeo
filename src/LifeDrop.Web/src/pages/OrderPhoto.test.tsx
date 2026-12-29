import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Me, Order } from '../api/admin.ts'
import { OrdersPage } from './OrdersPage.tsx'

const me = { id: 'm', email: 'm@t1', roles: [], permissions: ['orders.read'] } as Me
const list: Order[] = [{ id: 'o1', number: 'O-1', customerId: 'c', customerCode: 'C-1', customerName: 'Shifa', warehouseName: 'Main', createdBy: 'x', createdByEmail: 'rep@t1', status: 'placed', currency: 'IQD', total: 100, createdAt: '2026-12-20T08:00:00Z', items: [] } as unknown as Order]
const detail = { ...list[0]!, items: [{ lineNo: 1, productId: 'p', productCode: 'P-1', productName: 'Syrup', unit: 'box', quantity: 2, listPrice: 50, unitPrice: 50, lineTotal: 100, discounts: [], photoKey: 'abc123' }] } as unknown as Order

describe('the photo of the product in the details of an order (step 5.172)', () => {
  it('shows it beside the line when the product has one', async () => {
    const user = userEvent.setup()
    const admin = { orders: async () => list, orderCounts: async () => ({ total: 1, statuses: [], sellers: [], drivers: [] }), order: async () => detail, productPhotoUrl: (key: string) => `/product-photos/${key}`, savedViews: async () => [], orderDrafts: async () => [] } as unknown as AdminApi
    render(<OrdersPage admin={admin} me={me} />)
    await user.click(await screen.findByRole('button', { name: 'Details of O-1' }))
    const img = await screen.findByRole('presentation', { hidden: true })
    expect(img).toHaveAttribute('src', '/product-photos/abc123')
  })

  it('shows nothing for a line without a photo', async () => {
    const user = userEvent.setup()
    const noPhoto = { ...detail, items: [{ ...detail.items[0]!, photoKey: null }] } as unknown as Order
    const admin = { orders: async () => list, orderCounts: async () => ({ total: 1, statuses: [], sellers: [], drivers: [] }), order: async () => noPhoto, productPhotoUrl: (key: string) => key, savedViews: async () => [], orderDrafts: async () => [] } as unknown as AdminApi
    render(<OrdersPage admin={admin} me={me} />)
    await user.click(await screen.findByRole('button', { name: 'Details of O-1' }))
    await screen.findByText('P-1', { exact: false })
    expect(screen.queryByRole('presentation', { hidden: true })).not.toBeInTheDocument()
  })
})
