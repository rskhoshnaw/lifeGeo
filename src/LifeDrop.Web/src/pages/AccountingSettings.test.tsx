import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, type AccountingSettings, type AdminApi, type ExchangeRate, type FiscalPeriod, type JournalDraft, type Me, type PeriodClosing, type PeriodEvent } from '../api/admin.ts'
import { AccountingPart } from './AccountingSettings.tsx'

// Step 5.147: the company, the rate and the financial year in the system settings.
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me
const finance = me('finance.read', 'finance.manage')
const reader = me('finance.read')
const year = Number(iraqToday().slice(0, 4))
const rate = (id: number, value: number): ExchangeRate => ({ id, date: '2026-12-20', rate: value, note: null, createdBy: 'f@t1', createdAt: '2026-12-20T08:00:00Z' })
const settings = (currentRate: ExchangeRate | null): AccountingSettings => ({
  company: { legalName: 'Sample Ltd', phone: null, city: null, address: null, taxNumber: null, baseCurrency: 'IQD' }, postingEnabled: false, startDate: null, taxEnabled: false, currentRate, years: [],
})

function api(over: Partial<AdminApi> = {}, rates: ExchangeRate[] = []) {
  return {
    accountingSettings: vi.fn(async () => settings(rates[0] ?? null)), exchangeRates: vi.fn(async () => rates), fiscalPeriods: vi.fn(async () => [] as FiscalPeriod[]),
    saveAccountingCompany: vi.fn(async () => {}), addExchangeRate: vi.fn(async () => ({ id: 1 })), createFiscalYear: vi.fn(async () => {}),
    periodEvents: vi.fn(async () => [] as PeriodEvent[]), journalDrafts: vi.fn(async () => [] as JournalDraft[]), setPeriod: vi.fn(async () => {}),
    periodClosing: vi.fn(async () => ({ writes: false, day: '2026-03-31', rate: null, yearProfit: null, rows: [] }) as PeriodClosing), ...over,
  } as unknown as AdminApi
}

describe('accounting settings', () => {
  it('saves the company, with nothing for an empty field', async () => {
    const admin = api()
    render(<AccountingPart admin={admin} me={finance} part="company" />)
    const name = await screen.findByLabelText('Legal name')
    await userEvent.clear(name)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.type(name, 'New name')
    await userEvent.type(screen.getByLabelText('Tax number'), 'T-1')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(admin.saveAccountingCompany).toHaveBeenCalledWith({ legalName: 'New name', taxNumber: 'T-1', phone: null, city: null, address: null })
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.')
  })

  it('shows why a save was refused and says nothing was saved', async () => {
    render(<AccountingPart admin={api({ saveAccountingCompany: async () => { throw new ApiError(400, 'INVALID_DATA') } })} me={finance} part="company" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('a reader sees everything and can change nothing; without the permission nothing is asked', async () => {
    const admin = api({}, [rate(1, 1500)])
    const { unmount } = render(<><AccountingPart admin={admin} me={reader} part="company" /><AccountingPart admin={admin} me={reader} part="currency" /></>)
    expect(await screen.findByLabelText('Legal name')).toBeDisabled()
    expect(await screen.findByText(/has not been opened yet/)).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toEqual([])
    unmount()
    const other = api()
    render(<AccountingPart admin={other} me={me('payments.manage')} part="currency" />)
    expect(screen.getByText('Only the finance manager and the company manager see this part.')).toBeInTheDocument()
    expect(other.accountingSettings).not.toHaveBeenCalled()
  })

  it('adds a rate of one dollar and refuses the price of a hundred', async () => {
    const admin = api()
    render(<AccountingPart admin={admin} me={finance} part="currency" />)
    expect(await screen.findByText('No rate has been typed yet.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'New rate' }))
    const form = within(screen.getByRole('dialog'))
    const box = form.getByLabelText('1 USD in IQD')
    await userEvent.type(box, '151,000')
    expect(form.getByText(/not of 100 dollars/)).toBeInTheDocument()
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.clear(box)
    await userEvent.type(box, '1,510.5')
    await userEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(admin.addExchangeRate).toHaveBeenCalledWith(iraqToday(), 1510.5, null)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(admin.accountingSettings).toHaveBeenCalledTimes(2)
  })

  it('reads older rates after the last one shown and stops at the end', async () => {
    const page = Array.from({ length: 20 }, (_, i) => rate(40 - i, 1500 + i))
    const exchangeRates = vi.fn(async (before?: number) => (before ? [rate(3, 1400)] : page))
    render(<AccountingPart admin={api({ exchangeRates })} me={reader} part="currency" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Show older rates' }))
    expect(await screen.findByText('1,400')).toBeInTheDocument()
    expect(exchangeRates).toHaveBeenLastCalledWith(21)
    expect(screen.queryByRole('button', { name: 'Show older rates' })).not.toBeInTheDocument()
  })

  it('opens the financial year and then shows its months', async () => {
    let made = false
    const admin = api({
      createFiscalYear: vi.fn(async () => { made = true }),
      fiscalPeriods: vi.fn(async () => (made ? [{ id: 'a', year, month: 1, startsOn: `${year}-01-01`, endsOn: `${year}-01-31`, status: 'open' as const }] : [])),
    })
    render(<AccountingPart admin={admin} me={finance} part="currency" />)
    await userEvent.click(await screen.findByRole('button', { name: `Open the year ${year}` }))
    expect(await screen.findByText(`${year}-01-31`)).toBeInTheDocument()
    expect(admin.createFiscalYear).toHaveBeenCalledWith(year)
    expect(screen.queryByText(/has not been opened yet/)).not.toBeInTheDocument()
  })

  // Last year is over on any day the test runs, so every month of it can be closed.
  const last = year - 1
  const month = (n: number, status: 'open' | 'closed'): FiscalPeriod => ({ id: `m${n}`, year: last, month: n, startsOn: `${last}-0${n}-01`, endsOn: `${last}-0${n}-28`, status })
  const openLastYear = async () => userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Financial year' }), String(last))

  it('closes the first open month and reopens the last closed one, with a reason and its history', async () => {
    const admin = api({
      fiscalPeriods: vi.fn(async (y: number) => (y === last ? [month(1, 'closed'), month(2, 'closed'), month(3, 'open'), month(4, 'open')] : [])),
      periodEvents: vi.fn(async (y: number) => (y === last ? [{ id: 5, year: last, month: 2, action: 'closed' as const, reason: 'All checked', actor: 'f@t1', at: '2026-12-20T08:00:00Z' }] : [])),
      periodClosing: vi.fn(async () => ({ writes: true, day: `${last}-03-31`, rate: 1400, yearProfit: -84500, rows: [{ accountId: 'r', code: '1200', name: null, systemKey: 'receivable', currency: 'USD', balance: 100, base: 130000, newBase: 140000, difference: 10000 }] })),
      journalDrafts: vi.fn(async () => [{ id: 'd', date: `${last}-03-05` } as JournalDraft, { id: 'x', date: `${last}-04-05` } as JournalDraft]),
    })
    render(<AccountingPart admin={admin} me={finance} part="currency" />)
    await openLastYear()
    expect(await screen.findByText('All checked')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))   // one button only: March
    const dialog = within(await screen.findByRole('dialog'))
    // What will be written: the dollars of the customers at the rate of the last day, and in December the profit of the year.
    expect(await dialog.findByText(/written at .*1,400/)).toBeInTheDocument()
    expect(dialog.getByText(/10,000/)).toBeInTheDocument()
    expect(dialog.getByText(/its loss of .*84,500/)).toBeInTheDocument()
    expect(dialog.getByText('1 drafts of this month are not posted yet.')).toBeInTheDocument()
    await userEvent.click(dialog.getByRole('button', { name: 'Close' }))
    expect(admin.setPeriod).not.toHaveBeenCalled()                          // not without a reason
    await userEvent.type(dialog.getByRole('textbox'), 'Bank agrees')
    await userEvent.click(dialog.getByRole('button', { name: 'Close' }))
    expect(admin.setPeriod).toHaveBeenCalledWith('m3', true, 'Bank agrees')
    await userEvent.click(await screen.findByRole('button', { name: 'Reopen' }))
    await userEvent.type(within(await screen.findByRole('dialog')).getByRole('textbox'), 'Late bill')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Reopen' }))
    expect(admin.setPeriod).toHaveBeenLastCalledWith('m2', false, 'Late bill')
  })

  it('offers no closing to a reader', async () => {
    render(<AccountingPart admin={api({ fiscalPeriods: vi.fn(async () => [month(1, 'closed'), month(2, 'open')]) })} me={reader} part="currency" />)
    await openLastYear()
    expect(await screen.findByText(`${last}-02-28`)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Close|Reopen)$/ })).not.toBeInTheDocument()
  })
})
