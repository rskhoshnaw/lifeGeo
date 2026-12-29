import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Cheque, Me } from '../api/admin.ts'
import { answerAsk } from '../test-ask.ts'
import { ChequesPanel } from './ChequesPanel.tsx'

const cheque = (over: Partial<Cheque> = {}): Cheque => ({
  id: 'c1', seq: 1, number: 'CH-2026-00001', direction: 'received', partyId: 'p', partyName: 'Shifa', partyCode: 'C1', bank: 'Rafidain', chequeNumber: 'A-77', currency: 'IQD', amount: 5000, dueDate: '2026-12-01', status: 'in_hand',
  overdue: true, note: null, accountName: null, paymentNumber: null, waitsForApproval: false, createdBy: 'f@t1', createdAt: '2026-11-01T08:00:00Z', next: ['deposited', 'cleared', 'returned'], ...over,
})
const me = (...permissions: string[]): Me => ({ id: 'm', email: 'm@t1', roles: [], permissions })
const all = ['finance.read', 'finance.post', 'finance.approve', 'payments.manage', 'customers.read', 'purchasing.read']
function desk(over: Record<string, unknown> = {}, one = cheque()) {
  return {
    cheques: vi.fn(async () => [one]), chequeSums: async () => [{ direction: 'received', currency: 'IQD', open: 2, openAmount: 9000, overdue: 1, overdueAmount: 5000, bounced: 0, bouncedAmount: 0 }],
    cheque: async () => ({ cheque: one, events: [{ action: 'in_hand', note: null, actor: 'f@t1', at: '2026-11-01T08:00:00Z' }] }), moveCheque: vi.fn(async () => {}), addCheque: vi.fn(async () => {}),
    moneyAccounts: async () => [{ id: 'b1', name: 'TBI', currency: 'IQD', isActive: true }, { id: 'b2', name: 'Dollars', currency: 'USD', isActive: true }], suppliers: async () => [{ id: 's1', name: 'Medica', isActive: true }], ...over,
  } as unknown as AdminApi & { moveCheque: ReturnType<typeof vi.fn>; addCheque: ReturnType<typeof vi.fn>; cheques: ReturnType<typeof vi.fn> }
}

describe('cheques (step 5.162)', () => {
  it('shows what is still to come and clears a cheque into an account of its currency', async () => {
    const admin = desk()
    const user = userEvent.setup()
    render(<ChequesPanel admin={admin} me={me(...all)} />)
    const table = await screen.findByRole('table', { name: 'Cheques' })
    expect(table).toHaveTextContent('Shifa')
    expect(table).toHaveTextContent('Overdue')
    await waitFor(() => expect(screen.getByText('Received, not cleared').parentElement).toHaveTextContent('9,000'))
    expect(screen.getByText('Received, past the due date').parentElement).toHaveTextContent('Cheques: 1')
    await user.click(within(table).getByRole('button', { name: 'A-77' }))
    const file = within(await screen.findByRole('dialog'))
    await user.click(await file.findByRole('button', { name: 'It was cleared' }))
    const form = within(await file.findByRole('form', { name: 'It was cleared' }))
    expect(form.queryByRole('option', { name: /Dollars/ })).toBeNull()
    await user.selectOptions(form.getByRole('combobox', { name: 'Bank account or cash box' }), 'b1')
    await user.click(form.getByRole('button', { name: 'It was cleared' }))
    expect(admin.moveCheque).toHaveBeenCalledWith('c1', { id: expect.any(String), status: 'cleared', accountId: 'b1', note: null })
  })

  it('asks why a cheque is given back, and leaves the clearing to whoever may confirm payments', async () => {
    const admin = desk()
    const user = userEvent.setup()
    render(<ChequesPanel admin={admin} me={me('finance.read', 'finance.post')} />)
    await user.click(await screen.findByRole('button', { name: 'A-77' }))
    const file = within(await screen.findByRole('dialog'))
    expect(await file.findByRole('button', { name: 'Take to the bank' })).toBeInTheDocument()
    expect(file.queryByRole('button', { name: 'It was cleared' })).toBeNull()
    await user.click(file.getByRole('button', { name: 'Give back to the customer' }))
    await answerAsk(['Paid in cash'])
    expect(admin.moveCheque).toHaveBeenCalledWith('c1', { id: expect.any(String), status: 'returned', accountId: null, note: 'Paid in cash' })
  })

  it('writes a cheque for a supplier, and shows a refusal of the server', async () => {
    const admin = desk({ addCheque: vi.fn().mockRejectedValue(new Error('no net')) })
    const user = userEvent.setup()
    render(<ChequesPanel admin={admin} me={me('finance.read', 'finance.post', 'purchasing.read')} />)
    await user.click(await screen.findByRole('button', { name: 'New cheque' }))
    const form = within(await screen.findByRole('dialog'))
    await user.selectOptions(await form.findByRole('combobox', { name: 'Supplier' }), await form.findByRole('option', { name: 'Medica' }))
    await user.type(form.getByRole('textbox', { name: 'Bank' }), 'TBI')
    await user.type(form.getByRole('textbox', { name: 'Cheque number' }), 'B-9')
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()   // no amount yet
    await user.type(form.getByRole('textbox', { name: 'Amount' }), '250,000')
    await user.click(form.getByRole('button', { name: 'Save' }))
    expect(admin.addCheque).toHaveBeenCalledWith(expect.objectContaining({ direction: 'given', partyId: 's1', bank: 'TBI', chequeNumber: 'B-9', amount: 250000, currency: 'IQD' }))
    expect(await form.findByRole('alert')).toBeInTheDocument()
  })

  it('gives a reader no buttons and somebody without the books nothing at all', async () => {
    const admin = desk()
    const user = userEvent.setup()
    const { unmount } = render(<ChequesPanel admin={admin} me={me('finance.read')} />)
    expect(screen.queryByRole('button', { name: 'New cheque' })).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'A-77' }))
    const file = within(await screen.findByRole('dialog'))
    expect(await file.findByText('Received')).toBeInTheDocument()
    expect(file.queryByRole('button', { name: 'Take to the bank' })).toBeNull()
    unmount()
    const other = desk()
    render(<ChequesPanel admin={other} me={me('payments.manage')} />)
    expect(other.cheques).not.toHaveBeenCalled()
  })
})
