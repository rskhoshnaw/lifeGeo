import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, type AccountingSettings, type AdminApi, type ExchangeRate, type FiscalPeriod, type Me } from '../api/admin.ts'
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
    saveAccountingCompany: vi.fn(async () => {}), addExchangeRate: vi.fn(async () => ({ id: 1 })), createFiscalYear: vi.fn(async () => {}), ...over,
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
})
