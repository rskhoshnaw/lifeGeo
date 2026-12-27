import { render, screen, waitFor } from '@testing-library/react'
import { CustomerStatement } from './CustomerStatement.tsx'
import type { AdminApi, CustomerStatement as Statement } from '../api/admin.ts'

// Plan step 5.133: the statement shows each line with the balance after it, in the order the server sent.
describe('customer statement (step 5.133)', () => {
  it('shows every line with its amount and the running balance', async () => {
    const statement: Statement = {
      customerId: 'c1',
      lines: [
        { at: '2026-12-01T08:00:00Z', currency: 'IQD', kind: 'invoice', amount: 9000, running: 9000, orderId: 'o1', paymentId: null, note: null },
        { at: '2026-12-02T08:00:00Z', currency: 'IQD', kind: 'payment', amount: -5000, running: 4000, orderId: null, paymentId: 'p1', note: 'cash' },
      ],
    }
    const admin = { customerStatement: vi.fn().mockResolvedValue(statement) } as unknown as AdminApi
    render(<CustomerStatement admin={admin} customerId="c1" />)
    expect(await screen.findAllByText('9,000')).toHaveLength(2)   // the amount and the balance after it
    expect(screen.getByText('-5,000')).toBeTruthy()
    expect(screen.getByText('4,000')).toBeTruthy()
    expect(admin.customerStatement).toHaveBeenCalledWith('c1')
  })

  it('shows nothing when the customer has no lines', async () => {
    const admin = { customerStatement: vi.fn().mockResolvedValue({ customerId: 'c1', lines: [] }) } as unknown as AdminApi
    const { container } = render(<CustomerStatement admin={admin} customerId="c1" />)
    await waitFor(() => expect(admin.customerStatement).toHaveBeenCalled())
    expect(container.querySelector('table')).toBeNull()
  })
})
