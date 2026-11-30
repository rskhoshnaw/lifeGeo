import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Order } from '../api/admin.ts'
import { DeliveryIssues } from './DeliveryIssues.tsx'

const order = (over: Partial<Order> = {}): Order => ({
  id: 'o1', number: 'O-000001', customerId: 'c1', customerCode: 'C1', customerName: 'Shifa', visitId: null, warehouseId: 'w1', warehouseName: 'Erbil', createdBy: 'u', createdByEmail: 'rep@t1',
  status: 'delivered', currency: 'IQD', total: 105000, note: null, cancelReason: null, createdAt: '2026-12-01T08:00:00Z', driverEmail: 'driver@t1',
  items: [
    { lineNo: 1, productId: 'p1', productCode: 'P1', productName: 'First', unit: 'box', quantity: 10, listPrice: 10000, unitPrice: 10000, lineTotal: 100000, discounts: [], preparedQuantity: 10, deliveredQuantity: 10 },
    { lineNo: 2, productId: 'p2', productCode: 'P2', productName: 'Second', unit: 'box', quantity: 5, listPrice: 1000, unitPrice: 1000, lineTotal: 5000, discounts: [], preparedQuantity: 4, deliveredQuantity: 2, deliveryReason: 'customer refused' },
  ],
  ...over,
} as Order)

describe('shortages and returns at delivery (step 5.104)', () => {
  it('lists only the short lines with prepared, delivered and the reason', async () => {
    const deliveryIssues = vi.fn().mockResolvedValue([order()])
    render(<DeliveryIssues admin={{ deliveryIssues } as unknown as AdminApi} />)
    expect(await screen.findByText(/O-000001/)).toBeInTheDocument()
    expect(screen.getByText('P2 · Second')).toBeInTheDocument()
    expect(screen.queryByText('P1 · First')).not.toBeInTheDocument()   // delivered in full
    expect(screen.getByText('customer refused')).toBeInTheDocument()
    expect(deliveryIssues).toHaveBeenCalledWith(30)
  })

  it('shows a failed delivery with its reason, an empty note, and asks again for another period', async () => {
    const deliveryIssues = vi.fn().mockResolvedValueOnce([order({ status: 'delivery_failed', items: [], delivery: { failureReason: 'Pharmacy closed' } as Order['delivery'] })]).mockResolvedValue([])
    render(<DeliveryIssues admin={{ deliveryIssues } as unknown as AdminApi} />)
    expect(await screen.findByText('Not delivered: Pharmacy closed')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox'), '90')
    await waitFor(() => expect(deliveryIssues).toHaveBeenLastCalledWith(90))
    expect(await screen.findByText('No shortages or returns in this period.')).toBeInTheDocument()
  })
})
