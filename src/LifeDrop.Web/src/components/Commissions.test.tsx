import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, CommissionReport, Me } from '../api/admin.ts'
import { Commissions } from './Commissions.tsx'

const report: CommissionReport = { month: '2026-12', rows: [{ userId: 'u1', email: 'rep@t1', basis: 'sales', percent: 5, currency: 'IQD', base: 100000, commission: 5000 }] }

describe('the commission of the sellers in one month (step 5.174)', () => {
  it('shows every seller his own row and keeps the rates hidden from one without the right', async () => {
    const commissions = vi.fn(async () => report)
    const me = { id: 'u1', email: 'rep@t1', roles: [], permissions: [] } as Me
    render(<Commissions admin={{ commissions } as unknown as AdminApi} me={me} />)
    expect(await screen.findByText('rep@t1')).toBeInTheDocument()
    expect(screen.getByText((_, el) => el?.tagName === 'BDI' && el.textContent === '5,000 IQD')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Commission rates' })).not.toBeInTheDocument()
  })

  it('lets the finance manager open and change the rates, and a plain reader only see them', async () => {
    const user = userEvent.setup()
    const commissions = vi.fn(async () => report)
    const commissionRates = vi.fn(async () => [])
    const setCommissionRate = vi.fn(async () => undefined)
    const users = vi.fn(async () => [{ id: 'u1', email: 'rep@t1' }])
    const admin = { commissions, commissionRates, setCommissionRate, users } as unknown as AdminApi
    const me = { id: 'm', email: 'm@t1', roles: [], permissions: ['finance.manage'] } as Me
    render(<Commissions admin={admin} me={me} />)
    await user.click(await screen.findByRole('button', { name: 'Commission rates' }))
    await user.type(screen.getByRole('spinbutton', { name: 'Percent' }), '5')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(setCommissionRate).toHaveBeenCalledWith({ userId: null, basis: 'sales', percent: 5, validFrom: expect.stringMatching(/-01$/) })
  })

  it('reads the rates but cannot change them with finance.read alone', async () => {
    const user = userEvent.setup()
    const admin = { commissions: vi.fn(async () => report), commissionRates: vi.fn(async () => []) } as unknown as AdminApi
    const me = { id: 'm', email: 'm@t1', roles: [], permissions: ['finance.read'] } as Me
    render(<Commissions admin={admin} me={me} />)
    await user.click(await screen.findByRole('button', { name: 'Commission rates' }))
    await screen.findByText('No rate has been set yet.')
    expect(screen.queryByRole('spinbutton', { name: 'Percent' })).not.toBeInTheDocument()
  })
})
