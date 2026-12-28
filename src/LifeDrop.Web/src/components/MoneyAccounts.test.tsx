import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, type AdminApi, type Me, type MoneyAccount, type MoneyTransfer } from '../api/admin.ts'
import { MoneyAccounts } from './MoneyAccounts.tsx'

// Step 5.150: cash boxes and bank accounts, the account of a payment method, money moved.
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me
const finance = me('finance.read', 'finance.post', 'finance.manage')
const account = (id: string, name: string, currency: string, balance: number): MoneyAccount => ({ id, kind: 'cash', name, institution: null, accountNumber: null, currency, glAccountId: `gl-${id}`, glCode: `11-${id}`, isActive: true, balance, baseBalance: balance })
const accounts = [account('a', 'Till', 'IQD', 5000), account('b', 'Safe', 'IQD', 0), account('c', 'Dollars', 'USD', 100)]
const moved: MoneyTransfer = { id: 't1', seq: 1, number: 'TR-2026-00001', date: iraqToday(), fromName: 'Dollars', fromCurrency: 'USD', amountOut: 10, toName: 'Till', toCurrency: 'IQD', amountIn: 15000, note: null, entryId: 'e', entryNumber: 'JV-1', createdBy: null, reversesId: null, reversedById: null }

function api(over: Partial<AdminApi> = {}, list = accounts) {
  return {
    moneyAccounts: vi.fn(async () => list), moneyDefaults: vi.fn(async () => [{ method: 'cash', currency: 'IQD', accountId: 'a' }]), moneyTransfers: vi.fn(async () => [moved]), moveMoney: vi.fn(async () => {}), moveMoneyBack: vi.fn(async () => {}),
    setMoneyDefault: vi.fn(async () => {}), createMoneyAccount: vi.fn(async () => {}), updateMoneyAccount: vi.fn(async () => {}), ...over,
  } as unknown as AdminApi
}
const show = (admin: AdminApi, user = finance, onLedger = vi.fn()) => ({ onLedger, ...render(<MoneyAccounts admin={admin} me={user} onLedger={onLedger} />) })

describe('cash boxes and bank accounts', () => {
  it('moves money, asks for the second amount only between two currencies and warns below zero', async () => {
    const admin = api()
    show(admin)
    await userEvent.click(await screen.findByRole('button', { name: 'Move money' }))
    const form = within(screen.getByRole('dialog'))
    await userEvent.selectOptions(form.getByLabelText('From account'), 'a')
    await userEvent.selectOptions(form.getByLabelText('To account'), 'b')
    await userEvent.type(form.getByLabelText('Amount'), '7,500')
    expect(form.getByRole('status')).toHaveTextContent('More than stands in this account')
    await userEvent.selectOptions(form.getByLabelText('To account'), 'c')
    const save = form.getByRole('button', { name: 'Move money' })
    expect(save).toBeDisabled()
    await userEvent.type(form.getByLabelText('Amount that arrives (USD)'), '5.25')
    await userEvent.click(save)
    expect(admin.moveMoney).toHaveBeenCalledWith(expect.objectContaining({ fromAccountId: 'a', toAccountId: 'c', amountOut: 7500, amountIn: 5.25, date: iraqToday() }))
    expect(admin.moneyAccounts).toHaveBeenCalledTimes(2)   // the balances are read again
  })

  it('adds an account, shows a refusal and opens the ledger', async () => {
    const admin = api({ createMoneyAccount: vi.fn(async () => { throw new ApiError(409, 'DUPLICATE_CODE') }) })
    const { onLedger } = show(admin)
    await userEvent.click(await screen.findByRole('button', { name: 'Ledger of 11-c' }))
    expect(onLedger).toHaveBeenCalledWith('gl-c')
    await userEvent.click(screen.getByRole('button', { name: 'New account' }))
    const form = within(screen.getByRole('dialog'))
    await userEvent.type(form.getByLabelText('Account name'), 'Till')
    await userEvent.selectOptions(form.getByLabelText('Kind'), 'bank')
    await userEvent.type(form.getByLabelText('Bank'), 'First bank')
    await userEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(admin.createMoneyAccount).toHaveBeenCalledWith(expect.objectContaining({ kind: 'bank', name: 'Till', institution: 'First bank', accountNumber: null, currency: 'IQD' }))
    expect(await form.findByRole('alert')).toBeInTheDocument()
  })

  it('sets the account of a payment method and moves a transfer back with a reason', async () => {
    const admin = api()
    show(admin)
    await userEvent.selectOptions(await screen.findByLabelText('Cash · USD'), 'c')
    expect(admin.setMoneyDefault).toHaveBeenCalledWith('cash', 'USD', 'c')
    await userEvent.click(await screen.findByRole('button', { name: 'Move TR-2026-00001 back' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByRole('textbox'), 'Wrong box')
    await userEvent.click(dialog.getByRole('button', { name: 'Reverse' }))
    expect(admin.moveMoneyBack).toHaveBeenCalledWith('t1', expect.objectContaining({ date: iraqToday(), reason: 'Wrong box' }))
  })

  it('is read only for a reader, and closed without the permission', async () => {
    const { unmount } = show(api(), me('finance.read'))
    expect(await screen.findByLabelText('Cash · IQD')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /New account|Move|Edit/ })).not.toBeInTheDocument()
    unmount()
    const admin = api()
    show(admin, me('payments.manage'))
    expect(admin.moneyAccounts).not.toHaveBeenCalled()
  })
})
