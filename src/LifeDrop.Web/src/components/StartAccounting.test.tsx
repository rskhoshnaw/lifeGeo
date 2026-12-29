import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, type AdminApi, type Integrity, type Me, type OpeningReport } from '../api/admin.ts'
import { AccountingState, IntegrityReport, StartAccounting } from './StartAccounting.tsx'

// Step 5.160: starting the accounting, stopping it, and the books beside the lists of the program.
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me
const finance = me('finance.read', 'finance.post', 'finance.manage')
const reader = me('finance.read')
const report = (over: Partial<OpeningReport> = {}): OpeningReport => ({ date: '2027-01-01', rate: 1500, capital: -30000, problems: [], lines: [{ accountId: '1', code: '1200', name: null, systemKey: 'receivable', currency: 'USD', amount: 20, base: 30000 }], ...over })
const integrity = (over: Partial<Integrity> = {}): Integrity => ({
  started: true, startDate: '2027-01-01', agrees: true, notes: [], rows: [{ systemKey: 'receivable', currency: 'IQD', program: 500, books: 500, difference: 0 }],
  history: [{ id: 1, action: 'started', entryId: 'e1', entryNumber: 'JV-2027-00001', reason: null, actor: 'f@t1', at: '2027-01-01T05:00:00Z' }], ...over,
})
const account = (id: string, name: string, currency: string) => ({ id, name, currency, kind: 'cash', institution: null, accountNumber: null, glAccountId: id, glCode: id, isActive: true, balance: 0 })
const api = (over: object = {}) => ({
  moneyAccounts: vi.fn(async () => [account('a', 'Till', 'IQD'), account('b', 'Bank', 'USD')]), openingPreview: vi.fn(async () => report()), startAccounting: vi.fn(async () => {}), stopAccounting: vi.fn(async () => {}),
  integrity: vi.fn(async () => integrity()), accountingSettings: vi.fn(async () => ({ postingEnabled: false, startDate: null })), ...over,
}) as unknown as AdminApi

const plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '')

describe('starting the accounting', () => {
  it('sends the counted money, shows the entry first and starts only after the question', async () => {
    const [admin, started] = [api(), vi.fn()]
    render(<StartAccounting admin={admin} onClose={vi.fn()} onStarted={started} />)
    await userEvent.type(await screen.findByLabelText('Counted balance · Till · IQD'), '0')
    await userEvent.type(screen.getByLabelText('Counted balance · Bank · USD'), '-12.5')
    expect(screen.queryByRole('button', { name: 'Start the accounting' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    const counted = [{ accountId: 'a', balance: 0 }, { accountId: 'b', balance: -12.5 }]
    expect(admin.openingPreview).toHaveBeenCalledWith(counted)
    expect(await screen.findByText('Nothing is missing.')).toBeInTheDocument()
    const rows = within(screen.getByRole('table', { name: '3. The opening entry' })).getAllByRole('row').map((r) => plain(r.textContent!))
    expect(rows.slice(1)).toEqual(['1200 · Customers owe us30,00020 USD', 'Capital and opening balance30,000'])
    await userEvent.click(screen.getByRole('button', { name: 'Start the accounting' }))
    expect(admin.startAccounting).not.toHaveBeenCalled()
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Start the accounting' }))
    expect(admin.startAccounting).toHaveBeenCalledWith(counted)
    expect(started).toHaveBeenCalled()
  })

  it('cannot start while something is missing, and a changed balance has to be checked again', async () => {
    const admin = api({ openingPreview: async () => report({ problems: [{ key: 'no_rate', blocking: true, count: 1, detail: null }, { key: 'no_cost', blocking: false, count: 3, detail: null }] }) })
    render(<StartAccounting admin={admin} onClose={vi.fn()} onStarted={vi.fn()} />)
    await screen.findByLabelText('Counted balance · Till · IQD')
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText(/No exchange rate was typed/)).toBeInTheDocument()
    expect(screen.getByText(/3 products in stock have no purchase price/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start the accounting' })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Counted balance · Till · IQD'), 'x')
    expect(screen.queryByText(/No exchange rate was typed/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Check' })).toBeDisabled()
  })

  it('shows a refusal of the server', async () => {
    const started = vi.fn()
    render(<StartAccounting admin={api({ startAccounting: async () => { throw new ApiError(403, 'FORBIDDEN') } })} onClose={vi.fn()} onStarted={started} />)
    await screen.findByLabelText('Counted balance · Till · IQD')
    await userEvent.click(screen.getByRole('button', { name: 'Check' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Start the accounting' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Start the accounting' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(started).not.toHaveBeenCalled()
  })

  it('the overview offers the start only to whoever may start', async () => {
    const { unmount } = render(<AccountingState admin={api()} me={finance} onPrepare={vi.fn()} onCompare={vi.fn()} />)
    expect(await screen.findByRole('button', { name: 'Prepare the start' })).toBeInTheDocument()
    unmount()
    render(<AccountingState admin={api()} me={reader} onPrepare={vi.fn()} onCompare={vi.fn()} />)
    expect(await screen.findByRole('button', { name: 'Books against the program' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Prepare the start' })).not.toBeInTheDocument()
  })
})

describe('books against the program', () => {
  it('tells a difference and what wants a look, and opens the entry of the start', async () => {
    const open = vi.fn()
    render(<IntegrityReport admin={api({ integrity: async () => integrity({ agrees: false, rows: [{ systemKey: 'inventory', currency: 'IQD', program: 900, books: 700, difference: 200 }], notes: [{ key: 'payments_without_account', currency: 'USD', count: 2, amount: 30 }] }) })} me={reader} onEntry={open} />)
    expect(await screen.findByText('Something does not agree')).toBeInTheDocument()
    expect(plain(screen.getAllByRole('row')[1]!.textContent!)).toBe('Stock of goods · IQD900 IQD Debit700 IQD Debit200 IQD Debit')
    expect(plain(screen.getAllByRole('listitem')[0]!.textContent!)).toMatch(/^Confirmed payments without a box or bank: 2, 30 USD/)
    await userEvent.click(screen.getByRole('button', { name: 'JV-2027-00001' }))
    expect(open).toHaveBeenCalledWith('e1')
    expect(screen.queryByRole('button', { name: 'Stop the automatic entries' })).not.toBeInTheDocument()   // a reader stops nothing
  })

  it('stops only with a reason', async () => {
    const admin = api()
    render(<IntegrityReport admin={admin} me={finance} onEntry={vi.fn()} />)
    expect(await screen.findByText('Everything agrees')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Stop the automatic entries' }))
    const window = within(await screen.findByRole('dialog'))
    await userEvent.click(window.getByRole('button', { name: 'Stop the automatic entries' }))
    expect(admin.stopAccounting).not.toHaveBeenCalled()
    await userEvent.type(window.getByLabelText('Reason (kept in the history)'), 'Wrong rate')
    await userEvent.click(window.getByRole('button', { name: 'Stop the automatic entries' }))
    expect(admin.stopAccounting).toHaveBeenCalledWith('Wrong rate')
  })
})
