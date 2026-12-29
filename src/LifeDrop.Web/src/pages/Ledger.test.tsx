import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, ledgerPageSize, type AccountLedger, type AdminApi, type GlAccount, type LedgerRow, type Me, type TrialBalanceReport } from '../api/admin.ts'
import { LedgerPage } from './LedgerPage.tsx'
import { StatementsPage } from './StatementsPage.tsx'

// Step 5.149: the ledger of an account and the trial balance.
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me
const reader = me('finance.read')
const rent: GlAccount = { id: 'rent', code: '6200', name: null, systemKey: 'rent', type: 'expense', parentId: null, isGroup: false, currency: null, manualPosting: true, isActive: true }
const row = (n: number, over: Partial<LedgerRow> = {}): LedgerRow => ({
  lineId: n, entryId: `e${n}`, number: `JV-2026-${n}`, kind: 'manual', date: '2026-12-20', description: `Entry ${n}`, note: null, accountCode: '6200', accountName: null, accountSystemKey: 'rent',
  debit: 1000, credit: 0, currency: 'IQD', amount: 1000, balance: 1000 * n, ...over,
})
const ledger = (rows: LedgerRow[], over: Partial<AccountLedger> = {}): AccountLedger => ({ account: rent, opening: 0, debit: 5000, credit: 7000, closing: -2000, rows, ...over })
const first = `${iraqToday().slice(0, 4)}-01-01`

describe('the ledger of an account', () => {
  it('asks for an account first, then shows its sums, its lines and the side of the balance', async () => {
    const accountLedger = vi.fn(async () => ledger([row(1), row(2, { date: '2026-12-21', debit: 0, credit: 3000, currency: 'USD', amount: 2, balance: -2000 })]))
    render(<LedgerPage admin={{ glAccounts: async () => [rent], accountLedger } as unknown as AdminApi} me={reader} />)
    expect(await screen.findByText('Choose an account to see its ledger.')).toBeInTheDocument()
    expect(accountLedger).not.toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByLabelText('Account'), 'rent')
    const lines = within(await screen.findByRole('table')).getAllByRole('row').slice(1)
    expect(accountLedger).toHaveBeenCalledWith('rent', first, iraqToday())
    expect(lines[0]).toHaveTextContent(/1,000.*Debit/)
    expect(lines[1]).toHaveTextContent(/2,000.*Credit/)
    expect(screen.queryByRole('button', { name: /Load more/ })).not.toBeInTheDocument()
  })

  it('loads the next page after the last line and shows a refusal', async () => {
    const accountLedger = vi.fn(async (_id: string, _from: string, _to: string, after?: number) => ledger(after ? [row(101)] : Array.from({ length: ledgerPageSize }, (_, i) => row(i + 1))))
    const { unmount } = render(<LedgerPage admin={{ glAccounts: async () => [rent], accountLedger } as unknown as AdminApi} me={reader} initialAccount="rent" />)
    await userEvent.click(await screen.findByRole('button', { name: /more/i }))
    expect(accountLedger).toHaveBeenLastCalledWith('rent', first, iraqToday(), 100)
    expect(await screen.findByText('Entry 101')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /more/i })).not.toBeInTheDocument()
    unmount()
    render(<LedgerPage admin={{ glAccounts: async () => [rent], accountLedger: async () => { throw new ApiError(403, null) } } as unknown as AdminApi} me={reader} initialAccount="rent" />)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })
})

describe('the trial balance', () => {
  const report: TrialBalanceReport = {
    from: first, to: iraqToday(), rows: [{ accountId: 'rent', code: '6200', name: null, systemKey: 'rent', type: 'expense', opening: 100, debit: 50, credit: 0, closing: 150 }, { accountId: 'cap', code: '3100', name: 'Owner', systemKey: null, type: 'equity', opening: -100, debit: 0, credit: 50, closing: -150 }],
    totals: { openingDebit: 100, openingCredit: 100, debit: 50, credit: 50, closingDebit: 150, closingCredit: 150 },
  }
  it('puts every balance on its side, says that both sides are equal and opens the ledger', async () => {
    const onLedger = vi.fn()
    const trialBalance = vi.fn(async () => report)
    render(<StatementsPage admin={{ trialBalance, profitLoss: () => new Promise(() => {}) } as unknown as AdminApi} me={reader} company="T" onLedger={onLedger} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Trial balance' }))
    const rows = within(await screen.findByRole('table', { name: 'Trial balance' })).getAllByRole('row').slice(2).map((r) => [...r.querySelectorAll('td')].slice(1).map((c) => c.textContent))
    expect(rows).toEqual([['150', '', '50', '', '100', ''], ['', '150', '', '50', '', '100'], ['150', '150', '50', '50', '100', '100']])
    expect(screen.getByRole('status')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '6200 · Rent' }))
    expect(onLedger).toHaveBeenCalledWith('rent')
  })

  it('warns when the sides differ, and asks nothing without the permission', async () => {
    const { unmount } = render(<StatementsPage admin={{ profitLoss: () => new Promise(() => {}), trialBalance: async () => ({ ...report, totals: { ...report.totals, credit: 49 } }) } as unknown as AdminApi} me={reader} company="T" onLedger={vi.fn()} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Trial balance' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    unmount()
    const trialBalance = vi.fn()
    render(<StatementsPage admin={{ trialBalance } as unknown as AdminApi} me={me('payments.manage')} company="T" onLedger={vi.fn()} />)
    expect(screen.queryByRole('tab')).toBeNull()
    expect(trialBalance).not.toHaveBeenCalled()
  })
})
