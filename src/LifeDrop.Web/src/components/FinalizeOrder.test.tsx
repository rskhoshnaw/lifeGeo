import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Order } from '../api/admin.ts'
import { FinalizeOrder } from './FinalizeOrder.tsx'

const order = (over: Partial<Order> = {}): Order => ({
  id: 'o1', number: 'O-000001', customerId: 'c1', customerCode: 'C1', customerName: 'Shifa', visitId: null, warehouseId: 'w1', warehouseName: 'Erbil', createdBy: 'u', createdByEmail: 'rep@t1',
  status: 'placed', currency: 'IQD', total: 105000, note: 'please 10% and 5 free of P1', cancelReason: null, createdAt: '2026-12-01T08:00:00Z',
  items: [
    { lineNo: 1, productId: 'p1', productCode: 'P1', productName: 'First', unit: 'box', quantity: 10, listPrice: 10000, unitPrice: 10000, lineTotal: 100000, discounts: [], batchNumber: 'OLD-1', expiryDate: '2028-01-01' },
    { lineNo: 2, productId: 'p2', productCode: 'P2', productName: 'Second', unit: 'box', quantity: 5, listPrice: 1000, unitPrice: 1000, lineTotal: 5000, discounts: [], bonus: 1, batchNumber: 'OLD-2', expiryDate: '2028-02-01' },
  ],
  ...over,
})

describe('checking and finalizing an order (step 5.103)', () => {
  it('shows the visitor\'s request, sends the bonus of every line and the percentage, and reloads', async () => {
    const finalizeOrder = vi.fn().mockResolvedValue(undefined)
    const onDone = vi.fn()
    render(<FinalizeOrder admin={{ finalizeOrder } as unknown as AdminApi} order={order()} onDone={onDone} />)
    expect(screen.getByText(/please 10% and 5 free of P1/)).toBeInTheDocument()
    expect(screen.getByRole('spinbutton', { name: 'Bonus of P2' })).toHaveValue(1)               // what is set already
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Bonus of P1' }))
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Bonus of P1' }), '5')
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Discount on the whole order (%)' }))
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Discount on the whole order (%)' }), '10')
    await userEvent.clear(screen.getByRole('textbox', { name: 'Batch of P1' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Batch of P1' }), 'B-100')
    await userEvent.clear(screen.getByRole('textbox', { name: 'Batch of P2' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Batch of P2' }), ' B-200 ')
    fireEvent.change(screen.getByLabelText('Expiry of P1'), { target: { value: '2028-02-28' } })
    fireEvent.change(screen.getByLabelText('Expiry of P2'), { target: { value: '2029-01-01' } })
    await userEvent.click(screen.getByRole('button', { name: 'Finalize' }))
    await waitFor(() => expect(finalizeOrder).toHaveBeenCalledWith('o1', 10, [
      { lineNo: 1, bonus: 5, batchNumber: 'B-100', expiryDate: '2028-02-28' },
      { lineNo: 2, bonus: 1, batchNumber: 'B-200', expiryDate: '2029-01-01' },
    ], 'credit'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('does not send a negative bonus or a percentage over 100, and says who finalized it', async () => {
    const finalizeOrder = vi.fn()
    render(<FinalizeOrder admin={{ finalizeOrder } as unknown as AdminApi} order={order({ finalizedByEmail: 'manager@t1', finalizedAt: '2026-12-01T09:30:00Z', discountPercent: 5 })} onDone={() => {}} />)
    expect(screen.getByText('Finalized by manager@t1 at \u206601/12/2026, 12:30\u2069')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Finalize' })
    expect(save).toBeEnabled()
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Discount on the whole order (%)' }))
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Discount on the whole order (%)' }), '101')
    expect(save).toBeDisabled()
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Discount on the whole order (%)' }))
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Discount on the whole order (%)' }), '5')
    await userEvent.clear(screen.getByRole('spinbutton', { name: 'Bonus of P1' }))
    await userEvent.type(screen.getByRole('spinbutton', { name: 'Bonus of P1' }), '-2')
    expect(save).toBeDisabled()
    expect(finalizeOrder).not.toHaveBeenCalled()
  })

  it('shows the error of the server', async () => {
    render(<FinalizeOrder admin={{ finalizeOrder: vi.fn().mockRejectedValue(new Error('boom')) } as unknown as AdminApi} order={order()} onDone={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Finalize' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})

describe('bonus over the product limit (owner request 2026-12-27)', () => {
  it('shows the limit and marks a typed bonus that is more than it, in red', async () => {
    const withLimit = order({ items: [{ lineNo: 1, productId: 'p1', productCode: 'P1', productName: 'First', unit: 'box', quantity: 10, listPrice: 1, unitPrice: 1, lineTotal: 10, discounts: [], bonusPercent: 10 }] })
    render(<FinalizeOrder admin={{ finalizeOrder: vi.fn() } as unknown as AdminApi} order={withLimit} onDone={vi.fn()} />)
    const input = screen.getByRole('spinbutton', { name: 'Bonus of P1' })
    expect(screen.getByText('Bonus limit 10%')).toBeInTheDocument()
    expect(input.className).not.toContain('text-red-700')
    await userEvent.clear(input)
    await userEvent.type(input, '2')                       // 2 of 10 = 20 %, over 10 %
    expect(input.className).toContain('text-red-700')
    await userEvent.clear(input)
    await userEvent.type(input, '1')                       // exactly 10 %: allowed
    expect(input.className).not.toContain('text-red-700')
  })
})

describe('batch, expiry, payment and invoice number (step 5.101)', () => {
  it('does not save until every line has a batch and an expiry day', async () => {
    render(<FinalizeOrder admin={{ finalizeOrder: vi.fn() } as unknown as AdminApi} order={order()} onDone={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Finalize' })).toBeEnabled()   // the fixture lines already have a batch and expiry
    await userEvent.clear(screen.getByRole('textbox', { name: 'Batch of P1' }))
    expect(screen.getByRole('button', { name: 'Finalize' })).toBeDisabled()
    expect(screen.getByText('Every line needs its batch and expiry day before saving.')).toBeInTheDocument()
  })

  it('shows the invoice number once it is given', () => {
    render(<FinalizeOrder admin={{ finalizeOrder: vi.fn() } as unknown as AdminApi} order={order({ invoiceNumber: 10003, invoiceYear: 2026 })} onDone={vi.fn()} />)
    expect(screen.getByText('Invoice number 10003 (2026)')).toBeInTheDocument()
  })
})
