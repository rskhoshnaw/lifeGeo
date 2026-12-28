import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, type AdminApi, type Expense, type Me, type StatementEntry } from '../api/admin.ts'
import { BankMatch, parseBalance } from './BankMatch.tsx'
import { ExpensesPanel } from './ExpensesPanel.tsx'

// Step 5.161: expenses, and a money account beside the statement of the bank.
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me
const finance = me('finance.read', 'finance.post')
const reader = me('finance.read')
const account = (id: string, type: string, name: string, over = {}) => ({ id, code: id, name, systemKey: null, type, parentId: null, isGroup: false, isActive: true, manualPosting: true, currency: null, ...over })
const box = (id: string, name: string, currency: string, balance: number) => ({ id, name, currency, kind: 'cash', institution: null, accountNumber: null, glAccountId: id, glCode: id, isActive: true, balance })
const expense: Expense = { id: 'x1', seq: 4, number: 'EX-2026-00001', date: '2026-12-01', accountId: '62', accountCode: '6200', accountName: null, accountSystemKey: 'rent', paidFrom: 'Till', currency: 'IQD', amount: 5000, receiptNumber: 'R-1', note: 'Office', entryId: 'e', entryNumber: 'JV', createdBy: null, reversesId: null, reversedById: null }
const line = (entryId: string, amount: number): StatementEntry => ({ entryId, lineNo: 1, entryNumber: `JV-${entryId}`, date: '2026-12-02', description: null, reference: null, event: 'payment', amount })
const api = (over: object = {}) => ({
  expenses: vi.fn(async () => [expense]), glAccounts: vi.fn(async () => [account('62', 'expense', 'Rent'), account('40', 'income', 'Sales'), account('60', 'expense', 'Group', { isGroup: true }), account('69', 'expense', 'Locked', { manualPosting: false })]),
  moneyAccounts: vi.fn(async () => [box('a', 'Till', 'IQD', 1000), box('b', 'Bank', 'USD', 0)]), createExpense: vi.fn(async () => {}), reverseExpense: vi.fn(async () => {}),
  reconciliations: vi.fn(async () => []), openStatement: vi.fn(async () => ({ lastBalance: 100, lastDate: null, booksBalance: 420.5, lines: [line('1', 400.5), line('2', -80)] })), reconcile: vi.fn(async () => {}), cancelReconciliation: vi.fn(async () => {}), ...over,
}) as unknown as AdminApi

describe('expenses', () => {
  it('offers only kinds a voucher may use, warns below zero and sends the amount', async () => {
    const [admin, close] = [api(), vi.fn()]
    render(<ExpensesPanel admin={admin} me={finance} adding onAdding={close} />)
    const form = within(await screen.findByRole('dialog'))
    const kinds = within(await form.findByLabelText('Kind of expense')).getAllByRole('option').map((o) => o.textContent)
    expect(kinds).toEqual(['—', '62 · Rent'])
    await userEvent.selectOptions(form.getByLabelText('Kind of expense'), '62')
    await userEvent.selectOptions(form.getByLabelText('Paid from'), 'a')
    await userEvent.type(form.getByLabelText('Amount'), '2,500')
    expect(form.getByRole('status')).toBeInTheDocument()   // more than stands in the account
    await userEvent.type(form.getByLabelText('Receipt number'), 'R-9')
    await userEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(admin.createExpense).toHaveBeenCalledWith({ id: expect.any(String), date: iraqToday(), accountId: '62', moneyAccountId: 'a', amount: 2500, receiptNumber: 'R-9', note: null })
    expect(close).toHaveBeenCalledWith(false)
    expect(admin.expenses).toHaveBeenCalledTimes(2)
  })

  it('takes one back with a reason, filters, and a reader changes nothing', async () => {
    const admin = api()
    const { unmount } = render(<ExpensesPanel admin={admin} me={finance} adding={false} onAdding={vi.fn()} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Take back expense EX-2026-00001' }))
    const window = within(await screen.findByRole('dialog'))
    await userEvent.type(window.getByLabelText('Reason (kept in the history)'), 'Twice')
    await userEvent.click(window.getByRole('button', { name: 'Reverse' }))
    expect(admin.reverseExpense).toHaveBeenCalledWith('x1', { id: expect.any(String), date: iraqToday(), reason: 'Twice' })
    await userEvent.selectOptions(screen.getByLabelText('Kind of expense'), '62')
    expect(admin.expenses).toHaveBeenLastCalledWith({ from: '', to: '', accountId: '62' })
    unmount()
    render(<ExpensesPanel admin={api()} me={reader} adding={false} onAdding={vi.fn()} />)
    await screen.findByText('EX-2026-00001')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})

describe('matching with the bank', () => {
  it('reads a balance of zero and below zero', () => {
    expect(['0', '-12,500', '۵۰۰', 'x', ''].map((x) => parseBalance(x, 'IQD'))).toEqual([0, -12500, 500, undefined, undefined])
  })

  it('is saved only when the ticked lines bring the last balance to the one of the bank', async () => {
    const admin = api()
    render(<BankMatch admin={admin} me={finance} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Match with the bank' }))
    const form = within(await screen.findByRole('dialog'))
    await userEvent.selectOptions(form.getByLabelText('Account'), 'b')
    await userEvent.type(form.getByLabelText('Balance at the bank'), '500.5')
    await userEvent.click((await form.findAllByRole('checkbox'))[1]!)
    const save = form.getByRole('button', { name: 'Save the match' })
    expect(save).toBeDisabled()
    await userEvent.click(form.getAllByRole('checkbox')[1]!)
    await userEvent.click(form.getAllByRole('checkbox')[0]!)
    expect(form.getByRole('status')).toHaveTextContent('Both agree.')
    await userEvent.click(save)
    expect(admin.reconcile).toHaveBeenCalledWith({ id: expect.any(String), accountId: 'b', date: iraqToday(), balance: 500.5, note: null, lines: [{ entryId: '1', lineNo: 1 }] })
    expect(await screen.findByText('The match was saved.')).toBeInTheDocument()
  })

  it('cancels only the last one, and shows why the server refused', async () => {
    const row = { id: 'r1', accountId: 'a', accountName: 'Till', currency: 'IQD', date: '2026-12-01', balance: 5, lines: 1, note: null, createdBy: null, createdAt: '', cancelledBy: null, cancelReason: null, mayCancel: true }
    const admin = api({ reconciliations: async () => [row, { ...row, id: 'r0', mayCancel: false }], cancelReconciliation: async () => { throw new ApiError(409, 'STILL_IN_USE') } })
    render(<BankMatch admin={admin} me={finance} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this match' }))   // one button for two rows
    const window = within(await screen.findByRole('dialog'))
    await userEvent.type(window.getByLabelText('Reason (kept in the history)'), 'Wrong paper')
    await userEvent.click(window.getByRole('button', { name: 'Cancel this match' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})
