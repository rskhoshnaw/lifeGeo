import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, CustomerCredit } from '../api/admin.ts'
import { NewOrderForm } from '../pages/OrdersPage.tsx'
import { CreditTerms, CreditWarning } from './CustomerCredit.tsx'

const plain = (s: string | null) => (s ?? '').replace(/[\u2066-\u2069]/g, '')
const state = (more: object = {}) => ({ currency: 'IQD', balance: 900, openOrders: 50, overdue: 0, oldestDue: null, limit: 1000, overLimit: false, ...more })
const credit = (more: object = {}): CustomerCredit => ({ limitIqd: 1000, limitUsd: null, paymentDays: 30, updatedBy: null, updatedAt: null, currencies: [state(more), { ...state(), currency: 'USD', balance: 5, openOrders: 0, limit: null }] })

describe('credit of a customer', () => {
  it('warns above the limit with the order that is being written, and of late invoices, and otherwise says nothing', () => {
    const { rerender } = render(<CreditWarning credit={credit()} currency="IQD" more={50} />)
    expect(screen.queryByRole('note')).toBeNull()   // exactly the limit
    rerender(<CreditWarning credit={credit()} currency="IQD" more={51} />)
    expect(plain(screen.getByRole('note').textContent)).toBe('With open orders the customer owes 1,001 IQD; the limit is 1,000 IQD.')
    rerender(<CreditWarning credit={credit()} currency="USD" more={5000} />)
    expect(screen.queryByRole('note')).toBeNull()   // no limit in dollars
    rerender(<CreditWarning credit={credit({ overdue: 300, oldestDue: '2026-12-01' })} currency="IQD" />)
    expect(plain(screen.getByRole('note').textContent)).toBe('300 IQD is overdue since 2026-12-01.')
    rerender(<CreditWarning credit={null} currency="IQD" more={5000} />)
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('shows what is left and changes the terms: empty is no limit, 0 is cash only', async () => {
    const user = userEvent.setup()
    const admin = { setCustomerCredit: vi.fn(async () => undefined) }
    const onChanged = vi.fn()
    const { rerender } = render(<CreditTerms admin={admin as unknown as AdminApi} customerId="c1" credit={credit()} mayChange={false} onChanged={onChanged} />)
    expect(plain(document.body.textContent)).toContain('50 IQD left')
    expect(screen.queryByRole('button')).toBeNull()
    rerender(<CreditTerms admin={admin as unknown as AdminApi} customerId="c1" credit={credit()} mayChange onChanged={onChanged} />)
    await user.click(screen.getByRole('button', { name: 'Change the credit terms' }))
    const [iqd, usd, days] = [screen.getByLabelText('Credit limit (IQD)'), screen.getByLabelText('Credit limit (USD)'), screen.getByLabelText('Days to pay')]
    await user.type(iqd, 'x')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.clear(iqd); await user.type(usd, '0'); await user.clear(days)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(admin.setCustomerCredit).toHaveBeenCalledWith('c1', { limitIqd: null, limitUsd: 0, paymentDays: null })
    expect(onChanged).toHaveBeenCalled()
  })

  it('warns while an order is written and lets it be placed', async () => {
    const user = userEvent.setup()
    const admin = {
      customers: vi.fn(async () => []), warehousesForOrder: vi.fn(async () => [{ id: 'w', code: 'W', name: 'Main', kind: 'company', isDefault: true }]), suggestedOrder: vi.fn(async () => null), customerCredit: vi.fn(async () => credit()), orderDrafts: vi.fn(async () => []),
      customerPrices: vi.fn(async () => [{ productId: 'p', code: 'P', name: 'Syrup', price: 60, currency: 'IQD' }]), createOrder: vi.fn(async () => ({ id: 'o', number: 'ORD-1', total: 60, currency: 'IQD', creditWarnings: ['over_limit'] })),
    }
    const onPlaced = vi.fn()
    render(<NewOrderForm admin={admin as unknown as AdminApi} fixedCustomer={{ id: 'c1', code: 'C', name: 'Shifa' }} onPlaced={onPlaced} />)
    await user.selectOptions(await screen.findByLabelText('Product'), await screen.findByRole('option', { name: /Syrup/ }))
    await user.type(screen.getByLabelText('Quantity'), '1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    expect(plain((await screen.findByRole('note')).textContent)).toContain('owes 1,010 IQD')
    await user.click(screen.getByRole('button', { name: 'Place order' }))
    expect(onPlaced).toHaveBeenCalledWith(expect.stringContaining('over the credit limit'))
  })
})
