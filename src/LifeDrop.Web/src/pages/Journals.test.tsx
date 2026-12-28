import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, type AdminApi, type GlAccount, type JournalDetail, type JournalDraft, type JournalEntry, type Me } from '../api/admin.ts'
import { accountTree, voucherTotals } from '../components/ledger.ts'
import { AccountsPage } from './AccountsPage.tsx'
import { JournalsPage } from './JournalsPage.tsx'

// Step 5.148: vouchers written by hand, their reversal and the chart of accounts.
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me
const finance = me('finance.read', 'finance.post', 'finance.manage')
const reader = me('finance.read')
const onLedger = vi.fn()
const account = (id: string, code: string, over: Partial<GlAccount> = {}): GlAccount => ({ id, code, name: null, systemKey: null, type: 'expense', parentId: null, isGroup: false, currency: null, manualPosting: true, isActive: true, ...over })
const chart = [
  account('g1', '1000', { systemKey: 'assets', type: 'asset', isGroup: true }), account('cash', '1100', { systemKey: 'cash', type: 'asset', isGroup: true, parentId: 'g1' }),
  account('box', '1101', { name: 'Dollar box', type: 'asset', currency: 'USD', parentId: 'cash' }), account('rec', '1200', { systemKey: 'receivable', type: 'asset', parentId: 'g1', manualPosting: false }),
  account('g6', '6000', { systemKey: 'expenses', isGroup: true }), account('rent', '6200', { systemKey: 'rent', parentId: 'g6' }), account('old', '6990', { name: 'Old', parentId: 'g6', isActive: false }),
]
const entry = (n: number, over: Partial<JournalEntry> = {}): JournalEntry => ({
  id: `e${n}`, seq: n, number: `JV-2026-0000${n}`, kind: 'manual', date: '2026-12-20', description: `Voucher ${n}`, reference: null, total: 1500, createdBy: 'f@t1', createdAt: '2026-12-20T08:00:00Z',
  reversesId: null, reversesNumber: null, reversedById: null, reversedByNumber: null, ...over,
})
const detail = (e: JournalEntry): JournalDetail => ({ entry: e, lines: [
  { lineNo: 1, accountId: 'rent', accountCode: '6200', accountName: null, accountSystemKey: 'rent', debit: 1500, credit: 0, currency: 'USD', amount: 1, rate: 1500, note: null },
  { lineNo: 2, accountId: 'x', accountCode: '1102', accountName: 'Dinar box', accountSystemKey: null, debit: 0, credit: 1500, currency: 'IQD', amount: 1500, rate: 1, note: 'December' },
] })
const draft: JournalDraft = { id: 'd1', date: '2026-12-01', description: 'Half a voucher', reference: null, lines: [{ accountId: 'rent', currency: 'IQD', debit: 1000, credit: 0, note: null }], version: 4, createdBy: 'f@t1', updatedAt: '2026-12-01T08:00:00Z' }

function api(over: Partial<AdminApi> = {}, entries: JournalEntry[] = []) {
  return {
    glAccounts: vi.fn(async () => chart), exchangeRateOn: vi.fn(async (date: string) => ({ date, rate: 1500 as number | null })), journalDrafts: vi.fn(async () => [] as JournalDraft[]), journals: vi.fn(async () => entries),
    journal: vi.fn(async (id: string) => detail(entries.find((e) => e.id === id)!)), saveJournalDraft: vi.fn(async (d: { id: string; version: number | null }) => ({ id: d.id, version: (d.version ?? 0) + 1 })),
    postJournalDraft: vi.fn(async () => ({ id: 'e9', number: 'JV-2026-00009' })), deleteJournalDraft: vi.fn(async () => {}), reverseJournal: vi.fn(async () => ({ id: 'e8', number: 'JV-2026-00008' })),
    createGlAccount: vi.fn(async () => ({ id: 'n' })), updateGlAccount: vi.fn(async () => {}), ...over,
  } as unknown as AdminApi
}
const post = () => screen.getByRole('button', { name: 'Post' })
async function fill(line: number, name: string, side: 'Debit' | 'Credit', value: string, currency?: string) {
  await userEvent.selectOptions(await screen.findByLabelText(`Account, line ${line}`), name)
  if (currency) await userEvent.selectOptions(screen.getByLabelText(`Currency, line ${line}`), currency)
  await userEvent.type(screen.getByLabelText(`${side}, line ${line}`), value)
}
const confirmPost = async () => { await userEvent.click(post()); await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Post' })) }

describe('the sums of a voucher', () => {
  const line = (currency: string, debit: number, credit: number) => ({ currency, debit, credit })
  it('are exact, take a conversion difference below one dinar as rounding and nothing more', () => {
    expect(voucherTotals([line('IQD', 0, 5), line('IQD', 5, 0)], null)).toEqual({ debit: 5, credit: 5, difference: 0, balanced: true })
    expect(voucherTotals([line('USD', 0.01, 0), line('USD', 0.01, 0), line('USD', 0.01, 0), line('USD', 0, 0.03)], 1500.3333)).toEqual({ debit: 45.009, credit: 45.01, difference: 0, balanced: true })
    expect(voucherTotals([line('USD', 33.33, 0), line('IQD', 0, 50_328)], 1510)?.balanced).toBe(true)
    expect(voucherTotals([line('USD', 33.33, 0), line('IQD', 0, 50_330)], 1510)).toMatchObject({ difference: -1.7, balanced: false })
    expect(voucherTotals([line('IQD', 5, 0), line('IQD', 0, 4)], 1500)?.balanced).toBe(false)
    expect(voucherTotals([], 1500)?.balanced).toBe(false)
    expect(voucherTotals([line('USD', 1, 0)], null)).toBeNull()   // no rate: no total
    expect(voucherTotals([line('IQD', 90_000_000_000_000, 0), line('IQD', 1, 0), line('IQD', 0, 90_000_000_000_001)], null)?.balanced).toBe(true)
  })
})

describe('a journal voucher', () => {
  it('is saved and posted only when both sides are equal, with the accounts a person may use', async () => {
    const admin = api()
    render(<JournalsPage admin={admin} me={finance} startNew />)
    const first = await screen.findByLabelText('Account, line 1')
    expect([...first.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Choose an account', '1101 · Dollar box', '6200 · Rent'])   // no group, no control account, none out of use
    expect(post()).toBeDisabled()
    await fill(1, '6200 · Rent', 'Debit', '3,000')
    expect(screen.getByLabelText('Credit, line 1')).toBeDisabled()
    await fill(2, '1101 · Dollar box', 'Credit', '1')
    expect(screen.getByLabelText('Currency, line 2')).toHaveValue('USD')   // the box takes only dollars
    expect(screen.getByLabelText('Currency, line 2')).toBeDisabled()
    expect(await screen.findByText('Debit and credit are not equal.')).toBeInTheDocument()
    expect(post()).toBeDisabled()
    await userEvent.clear(screen.getByLabelText('Credit, line 2'))
    await userEvent.type(screen.getByLabelText('Credit, line 2'), '2')
    expect(await screen.findByText('Debit and credit are equal.')).toBeInTheDocument()
    await confirmPost()
    expect(await screen.findByText(/JV-2026-00009.* was posted/)).toBeInTheDocument()
    const sent = vi.mocked(admin.saveJournalDraft).mock.calls[0]![0]
    expect(sent).toMatchObject({ date: iraqToday(), version: null, lines: [{ accountId: 'rent', currency: 'IQD', debit: 3000, credit: 0, note: null }, { accountId: 'box', currency: 'USD', debit: 0, credit: 2, note: null }] })
    expect(admin.postJournalDraft).toHaveBeenCalledWith(sent.id, 1)
  })

  it('posted again after a lost answer sends the same draft and does not save it a second time', async () => {
    const postJournalDraft = vi.fn<AdminApi['postJournalDraft']>().mockRejectedValueOnce(new Error('network')).mockResolvedValue({ id: 'e9', number: 'JV-2026-00009' })
    const admin = api({ postJournalDraft })
    render(<JournalsPage admin={admin} me={finance} startNew />)
    await fill(1, '6200 · Rent', 'Debit', '1000')
    await fill(2, '6200 · Rent', 'Credit', '1000')
    await confirmPost()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await confirmPost()
    expect(await screen.findByText(/JV-2026-00009/)).toBeInTheDocument()
    expect(admin.saveJournalDraft).toHaveBeenCalledTimes(1)
    expect(postJournalDraft.mock.calls[1]).toEqual(postJournalDraft.mock.calls[0])
  })

  it('in dollars on a day without a rate cannot be posted and says why; it can be kept as a draft', async () => {
    const admin = api({ exchangeRateOn: async (date: string) => ({ date, rate: null }) })
    render(<JournalsPage admin={admin} me={finance} startNew />)
    await fill(1, '6200 · Rent', 'Debit', '5', 'USD')
    await fill(2, '1101 · Dollar box', 'Credit', '5')
    expect(await screen.findByText(/no dollar rate for this day/)).toBeInTheDocument()
    expect(post()).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByText('The draft was saved.')).toBeInTheDocument()
  })

  it('kept as a draft is continued with its version, and deleted after a question', async () => {
    const admin = api({ journalDrafts: vi.fn(async () => [draft]) })
    render(<JournalsPage admin={admin} me={finance} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Continue the draft' }))
    expect(await screen.findByLabelText('Debit, line 1')).toHaveValue('1000')
    await userEvent.type(screen.getByLabelText('Description'), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }))
    await screen.findByText('The draft was saved.')
    expect(admin.saveJournalDraft).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1', version: 4, description: 'Half a voucher!' }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete draft' }))
    expect(admin.deleteJournalDraft).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete draft' }))
    await waitFor(() => expect(admin.deleteJournalDraft).toHaveBeenCalledWith('d1'))
  })

  it('is reversed with a reason and a day that is not before it; one that was reversed is not offered again', async () => {
    const admin = api({}, [entry(2, { kind: 'reversal', reversesId: 'e1', reversesNumber: 'JV-2026-00001' }), entry(1, { reversedById: 'e2', reversedByNumber: 'JV-2026-00002' }), entry(3)])
    render(<JournalsPage admin={admin} me={finance} />)
    await userEvent.click(await screen.findByRole('button', { name: 'JV-2026-00001' }))
    let dialog = await screen.findByRole('dialog', { name: /JV-2026-00001/ })
    expect(within(dialog).queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: /Reversed by/ }))
    dialog = await screen.findByRole('dialog', { name: /JV-2026-00002/ })
    expect(within(dialog).queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close window' }))

    await userEvent.click(screen.getByRole('button', { name: 'JV-2026-00003' }))
    dialog = await screen.findByRole('dialog', { name: /JV-2026-00003/ })
    expect(within(dialog).getByText(/1 USD.* × 1,500/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reverse' }))
    const question = screen.getByRole('dialog', { name: /Reverse voucher/ })
    const day = within(question).getByLabelText('Date of the reversal')
    await userEvent.type(within(question).getByLabelText(/reason/i), 'Wrong account')
    await userEvent.clear(day); await userEvent.type(day, '2026-12-19')
    await userEvent.click(within(question).getByRole('button', { name: 'Reverse' }))
    expect(within(question).getByRole('alert')).toHaveTextContent('Not before the voucher')
    expect(admin.reverseJournal).not.toHaveBeenCalled()
    await userEvent.clear(day); await userEvent.type(day, '2026-12-20')
    await userEvent.click(within(question).getByRole('button', { name: 'Reverse' }))
    expect(await screen.findByText(/JV-2026-00008.* was posted/)).toBeInTheDocument()
    expect(admin.reverseJournal).toHaveBeenCalledWith('e3', '2026-12-20', 'Wrong account')
  })

  it('is only read by who may not post; the list is searched on the server', async () => {
    const admin = api({ journalDrafts: vi.fn(async () => [draft]) }, [entry(1)])
    render(<JournalsPage admin={admin} me={reader} startNew />)
    await userEvent.click(await screen.findByRole('button', { name: 'JV-2026-00001' }))
    expect(within(await screen.findByRole('dialog')).queryByRole('button', { name: 'Reverse' })).not.toBeInTheDocument()
    for (const name of ['New journal voucher', 'Continue the draft']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Number, description or reference'), 'rent{Enter}')
    expect(admin.journals).toHaveBeenLastCalledWith({ from: '', to: '', q: 'rent' })
  })
})

describe('the chart of accounts', () => {
  it('is a tree, and gives a new account a place below a group', async () => {
    expect(accountTree(chart).map((x) => [x.account.code, x.depth])).toEqual([['1000', 0], ['1100', 1], ['1101', 2], ['1200', 1], ['6000', 0], ['6200', 1], ['6990', 1]])
    const admin = api()
    render(<AccountsPage admin={admin} me={finance} onLedger={onLedger} />)
    await userEvent.click(await screen.findByRole('button', { name: 'New account' }))
    const form = within(screen.getByRole('dialog'))
    expect([...form.getByLabelText('Under group').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['—', '1000 · Assets', '1100 · Cash boxes', '6000 · Expenses'])
    await userEvent.selectOptions(form.getByLabelText('Under group'), 'cash')
    await userEvent.type(form.getByLabelText('Code'), '11a')
    await userEvent.type(form.getByLabelText('Account name'), 'Erbil box')
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.clear(form.getByLabelText('Code')); await userEvent.type(form.getByLabelText('Code'), '1102')
    await userEvent.selectOptions(form.getByLabelText('Currency'), 'IQD')
    await userEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(admin.createGlAccount).toHaveBeenCalledWith({ code: '1102', name: 'Erbil box', parentId: 'cash', isGroup: false, currency: 'IQD' })
  })

  it('renames a system account back to its own name, shows a refusal, and is read only without the permission', async () => {
    const admin = api({ updateGlAccount: vi.fn(async () => { throw new ApiError(409, 'ACCOUNT_NOT_ALLOWED') }) })
    const { unmount } = render(<AccountsPage admin={admin} me={finance} onLedger={onLedger} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit account 6200' }))
    const form = within(screen.getByRole('dialog'))
    expect(form.queryByRole('checkbox')).not.toBeInTheDocument()   // a system account stays in use
    await userEvent.click(form.getByRole('button', { name: 'Save' }))
    expect(admin.updateGlAccount).toHaveBeenCalledWith('rent', null, true)
    expect(await form.findByRole('alert')).toHaveTextContent('This account cannot be used here')
    unmount()
    render(<AccountsPage admin={api()} me={me('finance.post')} onLedger={onLedger} />)
    expect(await screen.findByText('6200 · Rent')).toBeInTheDocument()
    // Who may not change an account still opens its ledger.
    expect(screen.queryByRole('button', { name: /Edit|New account/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ledger of 6200' }))
    expect(onLedger).toHaveBeenCalledWith('rent')
  })
})
