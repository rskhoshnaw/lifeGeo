import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProfitReport } from '../components/ReportParts.tsx'
import App from '../App.tsx'
import { ApiClient } from '../api/client.ts'
import { iraqToday } from '../api/admin.ts'

// docs/PLANNED-FEATURES.md, section 2: the link is in the menu, the label "Under construction" is on the page, a button without a server side is disabled and nothing is asked
// of a route that does not exist, and a user without the permission does not see the page.
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
type Call = { method: string; path: string; body: unknown }

function show(permissions: string[], data: Record<string, unknown> = {}, hiddenModules: string[] = []) {
  const calls: Call[] = []
  const me = { id: 'm', email: 'm@t1', roles: [], permissions }
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('https://api.test', '')
    const method = init?.method ?? 'GET'
    if (path === '/auth/refresh') return json({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' })
    if (path === '/me') return json(me)
    if (path.startsWith('/company-config/')) return json({ tenantCode: 'T1', name: 'Sample company', industry: 'pharma', hiddenModules, texts: {} })
    calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
    if (method !== 'GET') return new Response(null, { status: 204 })
    const key = Object.keys(data).find((k) => (k.endsWith('*') ? path.startsWith(k.slice(0, -1)) : path === k))
    return key ? json(data[key]) : json({ code: 'NOT_FOUND' }, 404)
  }) as typeof fetch
  sessionStorage.clear()
  sessionStorage.setItem('lifedrop.refresh', 'r0')
  sessionStorage.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: me.email }))
  render(<App api={new ApiClient('https://api.test', fetcher, sessionStorage)} />)
  return { calls, user: userEvent.setup() }
}

async function openPage(user: ReturnType<typeof userEvent.setup>, id: string) {
  await screen.findByRole('navigation', { name: 'LifeDrop' })
  await screen.findAllByText('My account')
  await user.keyboard('{Control>}k{/Control}')
  await user.click(await within(await screen.findByRole('dialog')).findByRole('option', { name: (_, el) => el.id === `page-${id}` }))
}
const main = () => within(screen.getByRole('main'))
const tab = (name: string) => main().getByRole('tab', { name })
const disabled = (name: string) => {
  const button = main().getAllByRole('button', { name })[0]!
  expect(button).toBeDisabled()
  return button
}

const everything = ['customers.read', 'customers.approve', 'payments.read', 'payments.record', 'payments.manage', 'returns.read', 'returns.approve', 'orders.read', 'reports.read', 'warehouses.manage', 'visits.write', 'delivery.work', 'user.manageroles', 'audit.read']
const pages: [id: string, title: string, dead: string, needs: string[], tooLittle: string[]][] = [
  ['accounting', 'Accounting overview', '', ['payments.manage'], ['payments.read']],
  ['documents', 'Documents', '', ['payments.manage', 'orders.read'], ['orders.read']],
  ['mobileField', 'Field desk', '', ['visits.write'], ['reports.read']],
  ['systemSettings', 'System settings', '', ['user.manageroles'], ['payments.manage']],
  ['systemSettings', 'System settings', '', ['finance.read'], ['reports.read']],
  ['integrations', 'Integrations', 'Connect', ['user.manageroles'], ['payments.manage']],
]

describe('pages under construction', () => {
  it.each(pages.filter(([id]) => id !== 'accounting' && id !== 'documents' && id !== 'mobileField'))('%s: is in the menu with its label and says at the top what does not work', async (id, title, dead, needs) => {
    const { user, calls } = show(needs)
    await openPage(user, id)
    const heading = main().getByRole('heading', { level: 2, name: title })
    expect(within(heading.parentElement!).getByText('Under construction')).toBeInTheDocument()
    expect(main().getByRole('note').textContent!.length).toBeGreaterThan(30)
    const places = within(screen.getByRole('navigation', { name: 'LifeDrop' })).queryAllByRole('button').map((b) => b.textContent)
    expect(places).toContain(`${title}Under construction`)
    if (dead) expect(disabled(dead)).toHaveAccessibleDescription(/not built/)
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
  })

  it.each(pages)('%s: is hidden from a user without the permission', async (id, _title, _dead, _needs, tooLittle) => {
    const { user } = show(tooLittle)
    await screen.findByRole('navigation', { name: 'LifeDrop' })
    await screen.findAllByText('My account')
    await user.keyboard('{Control>}k{/Control}')
    const dialog = await screen.findByRole('dialog')
    await within(dialog).findAllByRole('option')
    expect(dialog.querySelector('#page-home')).not.toBeNull()
    expect(dialog.querySelector(`#page-${id}`)).toBeNull()
  })

  it('disappear together with the part the company switched off', async () => {
    const { user } = show(everything, {}, ['payments', 'orders'])
    await screen.findByRole('navigation', { name: 'LifeDrop' })
    await screen.findAllByText('My account')
    await user.keyboard('{Control>}k{/Control}')
    const dialog = await screen.findByRole('dialog')
    expect(['accounting', 'statements', 'documents', 'purchasing', 'bi'].filter((id) => dialog.querySelector(`#page-${id}`))).toEqual(['bi'])
  })
})

describe('approvals', () => {
  it('approves a waiting payment, shows the real sum and no counts to a person who may not see them', async () => {
    const payment = { id: 'p1', number: 'PAY-1', customerId: 'c', customerCode: 'C', customerName: 'Shifa', method: 'cash', direction: 'in', amount: 90000, currency: 'IQD', status: 'collected', createdAt: '2026-12-20T08:00:00Z' }
    const { user, calls } = show(['payments.read', 'payments.manage'], { '/payments*': [payment] })
    await openPage(user, 'approvals')
    const waiting = (await main().findByText('Amount waiting')).parentElement!
    expect(await within(waiting).findByText(/90,000/)).toBeInTheDocument()
    expect(main().queryByText('Approved today')).toBeNull()
    await user.click(await main().findByRole('button', { name: /Approve.*PAY-1/ }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }))
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/payments/p1/confirm'])
  })

  it('shows a purchase order that waits for the second person with its steps, and refuses it with a reason', async () => {
    const at = '2026-12-20T08:00:00Z'
    const request = (id: string, more: object) => ({ id, seq: 1, kind: 'purchase_order', documentId: 'd', number: `PO-${id}`, supplierName: 'Medica', amount: 30, currency: 'USD', baseAmount: 45000, levels: 2, status: 'submitted', requestedBy: 'w@t1', requestedAt: at, approvedByMe: false, decisions: [], ...more })
    const rows = [request('1', {}), request('2', { approvedByMe: true, decisions: [{ level: 1, decision: 'approved', by: 'm@t1', at, note: null }] })]
    const { user, calls } = show(['purchasing.read', 'finance.approve', 'finance.manage', 'costs.read'], {
      '/approvals/summary': { waiting: 2, waitingValue: [], approvedToday: 3, rejectedToday: 1 }, '/approvals?*': rows,
      '/approval-rules': { approvers: 2, rules: [{ kind: 'purchase_order', secondLevel: true, aboveIqd: 40000, updatedBy: null, updatedAt: null }, { kind: 'supplier_payment', secondLevel: false, aboveIqd: null, updatedBy: null, updatedAt: null }] },
    })
    await openPage(user, 'approvals')
    await waitFor(() => expect(main().getByText('Approved today').parentElement).toHaveTextContent('3'))
    expect(main().getByText('Rejected today').parentElement).toHaveTextContent('1')
    expect(await main().findByText(/PO-1/)).toBeInTheDocument()
    expect(main().queryByText(/PO-2/)).toBeNull()   // it waits for somebody else
    await user.click(tab('Purchase orders'))
    const table = await main().findByRole('table', { name: 'Purchase orders' })
    expect(table).toHaveTextContent('You approved it. Another person has to approve it too.')
    expect(within(table).getAllByRole('button', { name: /^Approve/ })).toHaveLength(1)
    await user.click(within(table).getByRole('button', { name: 'Reject PO-1' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByRole('textbox'), 'Too expensive')
    await user.click(dialog.getByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: '/approvals/1/decision', body: { decision: 'rejected', note: 'Too expensive' } }]))

    await user.click(main().getByRole('button', { name: 'Approval rules' }))
    const form = within(await screen.findByRole('form', { name: 'Payment to a supplier' }))
    await user.click(form.getByRole('checkbox', { name: 'A second person must also approve' }))
    await user.type(form.getByRole('textbox', { name: 'Only above (IQD)' }), '5,000,000')
    await user.click(form.getByRole('button', { name: 'Save' }))
    expect(await form.findByText('The rule was saved.')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'PUT')).toEqual([{ method: 'PUT', path: '/approval-rules/supplier_payment', body: { secondLevel: true, aboveIqd: 5000000 } }])
  })

  it('lets a person who only sees the costs look, without buttons, and not turn on a second level with one approver', async () => {
    const { user } = show(['costs.read'], { '/approvals/summary': { waiting: 0, waitingValue: [], approvedToday: 0, rejectedToday: 0 }, '/approvals?*': [],
      '/approval-rules': { approvers: 1, rules: [{ kind: 'purchase_order', secondLevel: false, aboveIqd: null, updatedBy: null, updatedAt: null }] } })
    await openPage(user, 'approvals')
    await user.click(tab('Supplier payments'))
    expect(await main().findByText('Nothing is waiting for you.')).toBeInTheDocument()
    await user.click(main().getByRole('button', { name: 'Approval rules' }))
    expect(await screen.findByRole('checkbox')).toBeDisabled()
    expect(screen.getByRole('note')).toHaveTextContent('at least two people')
  })
})

const ageing = { day: '2026-12-28', totals: [{ currency: 'IQD', customers: 1, upTo30: 500, upTo60: 400, over60: 0, total: 900, overdue: 400, count30: 2, count60: 1, countOver: 0 }],
  rows: [{ customerId: 'c', code: 'C', name: 'Shifa', city: 'Erbil', currency: 'IQD', upTo30: 500, upTo60: 400, over60: 0, total: 900, overdue: 400, oldest: '2026-11-20' }] }

describe('accounting and statements', () => {
  it('shows real payments, cash and debts, and leaves out what this person may not see', async () => {
    const { user } = show(['payments.read', 'payments.manage', 'customers.read', 'reports.read'], {
      '/payments?limit=50': [{ id: 'p1', number: 'PAY-1', customerCode: 'C', customerName: 'Shifa', direction: 'out', amount: 500, currency: 'IQD', status: 'confirmed', createdAt: '2026-12-20T08:00:00Z' }],
      '/reports/daily-cash*': [{ day: iraqToday(), currency: 'IQD', cashSales: 0, creditSales: 0, received: 700, paidOut: 0 }], '/reports/receivables-ageing': ageing,
    })
    await openPage(user, 'accounting')
    expect(await main().findByText('PAY-1')).toBeInTheDocument()
    expect(main().getByText(/− /)).toHaveTextContent('500')
    expect((await main().findByText('Customers owe us')).parentElement).toHaveTextContent('900 IQD')
    expect(main().queryByText('Net profit')).toBeNull()   // the books are not for this person
    expect(within(main().getByRole('table', { name: 'Age of debts' })).getAllByRole('row').map((r) => r.textContent!.replace(/[\u2066-\u2069]/g, ''))).toEqual(['AgeIQD', '0–30 days500 IQD (2 invoices)', '31–60 days400 IQD (1 invoices)', 'More than 60 days0 IQD (0 invoices)', 'Total900 IQD', 'Past the agreed days400 IQD'])
    await user.click(tab('Receivables'))
    const list = await main().findByRole('table', { name: 'All customers' })
    expect(list).toHaveTextContent(/Shifa.*900 IQD.*400 IQD.*500.*400.*2026-11-20/)
    await user.type(main().getByRole('searchbox', { name: 'Search customer, code or city' }), 'zzz')
    expect(within(list).getAllByRole('row')).toHaveLength(1)
    expect(main().getByRole('tab', { name: 'Cheques' })).toBeInTheDocument()  // step 5.162
    expect(main().queryByText('Under construction')).toBeNull()                  // everything on this page works
  })

  it('has the vouchers in a tab, a button for a new one, their own places in the menu and in quick create', async () => {
    const data = { '/accounting/journals*': [], '/accounting/journal-drafts': [], '/accounting/accounts': [], '/accounting/exchange-rates/on*': { date: iraqToday(), rate: null } }
    const { user } = show(['payments.manage', 'finance.read', 'finance.post'], data)
    await openPage(user, 'accounting')
    await user.click(tab('Journal vouchers'))
    expect(await main().findByText('No voucher yet.')).toBeInTheDocument()
    await user.click(main().getAllByRole('button', { name: 'New journal voucher' })[0]!)
    expect(await main().findByRole('heading', { level: 2, name: 'New journal voucher' })).toBeInTheDocument()
    expect(window.location.hash).toBe('#/journals')
    await openPage(user, 'accounts')
    expect(main().getByRole('heading', { level: 2, name: 'Chart of accounts' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Quick create' }))
    expect(within(screen.getByRole('button', { name: 'Quick create' }).parentElement!).getByRole('button', { name: 'New journal voucher' })).toBeInTheDocument()
  })

  it('has no voucher anywhere for who may not read the books', async () => {
    const { user, calls } = show(['payments.manage'])
    await openPage(user, 'accounting')
    expect(main().queryByRole('tab', { name: 'Journal vouchers' })).not.toBeInTheDocument()
    expect(main().queryByRole('button', { name: 'New journal voucher' })).not.toBeInTheDocument()
    expect(calls.filter((c) => c.path.startsWith('/accounting/'))).toEqual([])
  })

  it('shows the statements with the sums of the server, a warning, and nothing to a person without the books', async () => {
    const totals = { netSales: 1500, costOfSales: -1000, grossProfit: 500, expenses: -200, other: 0, netProfit: 300 }
    const none = { netSales: 0, costOfSales: 0, grossProfit: 0, expenses: 0, other: 0, netProfit: 0 }
    const row = (systemKey: string, more: object) => ({ accountId: systemKey, code: '1', name: null, systemKey, ...more })
    const { user } = show(['finance.read'], {
      '/reports/profit-loss*': { from: '2026-01-01', to: '2026-12-28', beforeFrom: '2025-01-01', beforeTo: '2025-12-28', totals, beforeTotals: none, productsWithoutCost: 2,
        rows: [row('sales', { section: 'income', amount: 1500, before: 0 }), row('cost_of_goods', { section: 'cost', amount: -1000, before: 0 }), row('rent', { section: 'expense', amount: -200, before: 0 })] },
      '/reports/balance-sheet*': { day: '2026-12-28', assets: 1000, liabilities: 400, equity: 300, profit: 300, rows: [row('inventory', { type: 'asset', balance: 1000 }), row('payable', { type: 'liability', balance: 400 }), row('capital', { type: 'equity', balance: 300 })] },
      '/reports/cash-flow*': { from: '2026-01-01', to: '2026-12-28', beforeFrom: '2025-01-01', beforeTo: '2025-12-28', opening: 100, closing: 500, beforeOpening: 0, beforeClosing: 100, rows: [{ part: 'expenses', amount: -200, before: 0 }, { part: 'customers', amount: 600, before: 100 }] },
    })
    await openPage(user, 'statements')
    const lines = (table: HTMLElement) => [...table.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent!.replace(/[\u2066-\u2069]/g, '')).join(' | '))
    expect(lines(await main().findByRole('table', { name: 'Profit and loss' }))).toEqual(['Income', 'Sales | 1,500 | 0', 'Net sales | 1,500 | 0', 'Cost of goods sold', 'Cost of goods sold | -1,000 | 0', 'Gross profit | 500 | 0',
      'Expenses', 'Rent | -200 | 0', 'Total expenses | -200 | 0', 'Net profit | 300 | 0'])
    expect(main().getByRole('note')).toHaveTextContent('2 products were sold without a known purchase price')
    expect(main().getByText(/33\.3% of net sales/)).toBeInTheDocument()
    await user.click(tab('Balance sheet'))
    const sheet = lines(await main().findByRole('table', { name: 'Balance sheet' }))
    expect(sheet).toContain('Total assets | 1,000')
    expect(sheet.at(-1)).toBe('Total debts and capital | 1,000')
    await user.click(tab('Cash flow'))
    expect(lines(await main().findByRole('table', { name: 'Cash flow' }))).toEqual(['Money at the start | 100 | 0', 'From customers | 600 | 100', 'For expenses | -200 | 0', 'Money at the end | 500 | 100'])
  })
})

describe('printed documents', () => {
  it('shows a chosen order as an invoice and prints only that paper', async () => {
    const order = { id: 'o1', number: 'ORD-1', customerCode: 'C', customerName: 'Shifa', warehouseName: 'Main', total: 100, currency: 'IQD', status: 'delivered', createdAt: '2026-12-20T08:00:00Z', note: null, invoiceNumber: 7, invoiceYear: 2026, items: [{ lineNo: 1, productCode: 'P', productName: 'Sample', unit: 'box', quantity: 1, unitPrice: 100, lineTotal: 100 }] }
    const print = vi.spyOn(window, 'print').mockImplementation(() => { expect(document.body).toHaveClass('print-document') })
    const { user } = show(['orders.read', 'payments.manage'], { '/orders?limit=50': [order], '/orders/o1': order })
    await openPage(user, 'documents')
    disabled('Print / save as PDF')
    await user.selectOptions(main().getByRole('combobox', { name: 'Invoice' }), await main().findByRole('option', { name: /ORD-1/ }))
    const sheet = await main().findByRole('article', { name: 'Invoice 7 / 2026' })
    expect(sheet).toHaveTextContent('Sample company')
    expect(sheet).toHaveTextContent('Shifa')
    expect(sheet.querySelector('header, nav, aside')).toBeNull()   // the print style hides these everywhere
    await user.click(main().getByRole('button', { name: 'Print / save as PDF' }))
    expect(print).toHaveBeenCalledTimes(1)
    print.mockRestore()
  })

  it('prints the papers of purchasing and accounting for the finance manager', async () => {
    const entry = { id: 'e1', seq: 4, number: 'JV-2026-00004', kind: 'manual', date: '2026-12-20', description: 'Rent', reference: null, total: 900, createdBy: 'f@t1', createdAt: '2026-12-20T08:00:00Z', reversesId: null, reversedById: null }
    const { user } = show(['payments.manage', 'finance.read', 'purchasing.read', 'costs.read'], { '/accounting/journals/e1': { entry, lines: [] }, '/accounting/journals?*': [entry], '/purchase-orders?*': [], '/suppliers': [{ id: 's1', name: 'Medica' }], '/suppliers/s1/statement': [{ seq: 1, date: '2026-12-20', kind: 'bill', currency: 'IQD', amount: 700, running: 700, note: null, refId: 'b' }] })
    await openPage(user, 'documents')
    await user.click(tab('Journal voucher'))
    await user.selectOptions(main().getByRole('combobox', { name: 'Journal voucher' }), await main().findByRole('option', { name: /JV-2026-00004 · Rent/ }))
    expect(await main().findByRole('article', { name: 'Journal voucher JV-2026-00004' })).toHaveTextContent('Sample company')
    await user.click(tab('Supplier statement'))
    await user.selectOptions(main().getByRole('combobox', { name: 'Supplier statement' }), await main().findByRole('option', { name: 'Medica' }))
    expect(await main().findByRole('article', { name: /^Supplier statement/ })).toHaveTextContent('700 IQD')
  })

  it('offers only the papers whose records the user may read', async () => {
    const { user } = show(['orders.read', 'payments.manage'])
    await openPage(user, 'documents')
    for (const name of ['Purchase order', 'Goods receipt', 'Debit note', 'Journal voucher']) expect(main().queryByRole('tab', { name })).not.toBeInTheDocument()
    expect(main().queryByRole('tab', { name: 'Return credit' })).not.toBeInTheDocument()
    expect(main().getByRole('tab', { name: 'Delivery note' })).toBeInTheDocument()
  })
})

const counts = (orders: number, total: number) => ({ visitsPlanned: 0, visitsCompleted: 0, orders, ordersDelivered: orders, ordersDeliveryFailed: 0, orderTotals: [{ currency: 'IQD', total }], paymentsConfirmed: [], paymentsWaiting: [], returnsApproved: 0, newCustomers: 0, followUpsOverdue: 0 })
const kpis = { from: '', to: '', total: { counts: counts(4, 1000), rates: {} }, users: [], alerts: [] }

describe('advanced reports and business intelligence', () => {
  const reports = { '/reports/kpis*': kpis, '/reports/sales*': { rows: [], total: { id: null, name: null, orders: 0, ordersDelivered: 0, orderTotals: [], returnsApproved: 0, returnTotals: [], netSales: [] } }, '/warehouses/stock': [{ warehouseId: 'w', warehouseName: 'Main', productId: 'x', productCode: 'P', productName: 'Sample', unit: 'box', quantity: 12, counted: true }] }
  const profit = { from: '', to: '', rows: [{ key: 'a', code: 'P', name: 'Sample', orders: 2, quantity: 5, sales: 1000, cost: 750, profit: 250, missing: false }, { key: null, code: null, name: null, orders: 1, quantity: 1, sales: 10, cost: 30, profit: -20, missing: true }],
    total: { key: null, code: null, name: null, orders: 3, quantity: 6, sales: 1010, cost: 780, profit: 230, missing: true } }
  const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((c) => c.textContent!.replace(/[\u2066-\u2069]/g, ''))

  it('shows sales and stock counts, and never asks for cost or profit for who may not see them', async () => {
    const { user, calls } = show(['reports.read', 'warehouses.manage'], reports)
    await openPage(user, 'advancedReports')
    expect(await main().findByText(/1,000/)).toBeInTheDocument()
    expect(main().queryByRole('tab', { name: 'Age of debts' })).toBeNull()
    await user.click(tab('Stock value'))
    const row = (await main().findByText('P · Sample')).closest('tr')!
    expect(row).toHaveTextContent('12')
    expect(within(row).getAllByRole('cell')).toHaveLength(4)
    await user.click(tab('Profit'))
    expect(main().getByText(/Only the finance manager and the company manager/)).toBeInTheDocument()
    expect(calls.filter((c) => /profitability|stock-value|ageing/.test(c.path))).toEqual([])
  })

  it('shows value, age of debts and profit to who may, and saves the table for Excel', async () => {
    const saved: string[] = []
    const url = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { void (blob as Blob).text().then((x) => saved.push(x)); return 'blob:x' })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { user, calls } = show(['reports.read', 'warehouses.manage', 'costs.read', 'payments.read'], { ...reports, '/reports/receivables-ageing': ageing, '/reports/stock-value': { value: 1200, withoutCost: 0, warehouses: [], products: [{ warehouseId: 'w', productId: 'x', code: 'P', name: 'Sample', unit: 'box', quantity: 12, average: 100, value: 1200 }] },
      '/reports/profitability*by=month': { ...profit, by: 'month' }, '/reports/profitability*': profit })
    await openPage(user, 'advancedReports')
    expect((await main().findByText('Value of the stock')).parentElement).toHaveTextContent('1,200 IQD')
    expect(main().getByText('Profit margin').parentElement).toHaveTextContent('22.8%')
    await user.click(tab('Stock value'))
    await waitFor(() => expect(cells(main().getByText('P · Sample').closest('tr')!).slice(-2)).toEqual(['100', '1,200']))
    await user.click(tab('Age of debts'))
    expect(await main().findByRole('table', { name: 'All customers' })).toBeInTheDocument()
    expect(main().getByRole('link', { name: 'Shifa' })).toHaveAttribute('href', '#/customer/c')
    await user.click(main().getByRole('button', { name: 'Excel' }))
    await waitFor(() => expect(saved[0]).toContain('"Total","900 IQD"'))
    expect(calls.some((c) => c.path.startsWith('/reports/profitability?'))).toBe(true)
    url.mockRestore()
  })

  it('compares two periods; margin and days to collect come from the books of the whole company', async () => {
    const statement = { rows: [], totals: { netSales: 1000, grossProfit: 250 } }
    const { user } = show(['reports.read', 'finance.read', 'costs.read'], { '/regions': [{ id: 'r', name: 'North' }], '/reports/kpis*': kpis, '/reports/sales*': { rows: [{ id: 'a', name: 'Erbil', orders: 1, total: [], returns: [], netSales: [{ currency: 'IQD', total: 1000 }] }] },
      '/reports/profit-loss*': statement, '/reports/balance-sheet*': { rows: [{ systemKey: 'receivable', balance: 700 }, { systemKey: 'undelivered_sales', balance: 700 }] }, '/reports/profitability*': { ...profit } })
    await openPage(user, 'bi')
    expect(await main().findByText('Erbil')).toBeInTheDocument()
    expect(main().getByText('Average order').parentElement).toHaveTextContent('250')
    expect((await main().findByText('Profit margin')).parentElement).toHaveTextContent('25%')
    expect(main().getByText('Days to collect').parentElement).toHaveTextContent(/^Days to collect0/)   // everything owed is not delivered yet
  })

  it('builds a free report: the group and the numbers one chooses', async () => {
    const { user, calls } = show(['reports.read', 'costs.read'], { '/regions': [], '/reports/kpis*': kpis, '/reports/sales*': { rows: [] }, '/report-views': [] })
    await openPage(user, 'bi')
    await user.click(tab('Report builder'))
    await user.selectOptions(main().getByLabelText('Group by'), 'City')
    expect(calls.some((c) => /profitability.*by=city/.test(c.path))).toBe(true)
  })

  it('shows only the chosen numbers and marks goods without a purchase price', () => {
    render(<ProfitReport admin={{ profitability: (from: string, to: string, by: string) => Promise.resolve({ ...profit, from, to, by }) } as never} from="2026-12-01" to="2026-12-28" by="manufacturer" show={['profit', 'margin']} />)
    return waitFor(() => {
      const rows = screen.getAllByRole('row')
      expect(rows[0]).toHaveTextContent('MakerGross profitProfit margin')
      expect(cells(rows[1]!)).toEqual(['P · Sample', '250', '25%'])
      expect(cells(rows[2]!)).toEqual(['Not written No purchase price', '-20', '-200%'])
      expect(cells(rows[3]!)).toEqual(['Total', '230', '22.8%'])
      expect(screen.getByRole('note')).toHaveTextContent('too high')
    })
  })
})

describe('field desk', () => {
  it('gives the driver the open deliveries with call and directions, and hands one over with a signature (step 5.176)', async () => {
    const order = { id: 'o1', number: 'ORD-1', customerName: 'Shifa', total: 100, currency: 'IQD', status: 'on_the_way', createdAt: '2026-12-20T08:00:00Z' }
    const item = { lineNo: 1, productId: 'p', productCode: 'P-1', productName: 'Sample', unit: 'box', quantity: 2, listPrice: 50, unitPrice: 50, lineTotal: 100, discounts: [] }
    const { user, calls } = show(['delivery.work'], { '/deliveries?limit=50': [order], '/deliveries/o1': { ...order, pricesHidden: true, items: [item], delivery: { address: 'Street 1', phone: '0750', latitude: 36.1, longitude: 44 } } })
    await openPage(user, 'mobileField')
    expect(await main().findByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:0750')
    expect(main().getByRole('link', { name: 'Directions' })).toHaveAttribute('href', expect.stringContaining('destination=36.1,44'))
    expect(main().queryByText(/100/)).not.toBeInTheDocument()
    await user.click(main().getByRole('button', { name: 'Delivered' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('img', { name: 'Box to sign in' })).toBeInTheDocument()   // the signature itself needs a real canvas, not available in jsdom
    await user.type(within(dialog).getByLabelText('Name of the person who received'), 'Ali')
    await user.click(within(dialog).getByRole('button', { name: 'Delivered' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/deliveries/o1/deliver')).toBe(true))
    expect(calls.find((c) => c.path === '/deliveries/o1/deliver')!.body).toMatchObject({ receiverName: 'Ali', signature: null, lines: [{ lineNo: 1, quantity: 2, reason: null }] })
    expect(main().queryByRole('tab', { name: 'Seller' })).not.toBeInTheDocument()
  })

  it('shows the seller the next open visit; check-in stays in the phone app', async () => {
    const visit = (id: string, status: string, customerName: string) => ({ id, userId: 'm', customerId: id, status, customerName, customerCode: id, plannedTime: '09:30:00' })
    const { user, calls } = show(['visits.write'], { '/visit-plan?*': [visit('a', 'Completed', 'First'), visit('b', 'Planned', 'Second')] })
    await openPage(user, 'mobileField')
    expect(await main().findByRole('heading', { name: 'Second' })).toBeInTheDocument()
    expect(main().queryByText('First')).not.toBeInTheDocument()
    expect(disabled('Check in')).toHaveAccessibleDescription(/phone app/)
    expect(calls.some((c) => c.path.startsWith('/customers/'))).toBe(false)   // without customers.read the card is not asked for
  })
})

describe('system settings and integrations', () => {
  it('saves the shift alerts, the one setting that works, and only for who may', async () => {
    const { user, calls } = show(['user.manageroles', 'alerts.read', 'alerts.handle'], { '/settings/shift-alerts': { shiftWindowHours: 12, stationaryMinutes: 45 } })
    await openPage(user, 'systemSettings')
    expect(await main().findByText('Sample company')).toBeInTheDocument()
    expect(main().getByText('Only the finance manager and the company manager see this part.')).toBeInTheDocument()
    expect(calls.filter((c) => c.path.startsWith('/accounting'))).toEqual([])
    await user.click(tab('Currency and financial year'))
    expect(disabled('Save')).toBeInTheDocument()   // the payment terms, not built yet
    await user.click(tab('GPS rules'))
    const block = await main().findByRole('article', { name: /shift/i })
    await user.click(await within(block).findByRole('button', { name: 'Save' }))
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual(['/settings/shift-alerts'])
  })

  it('does not ask for a state the user may not read and connects to nothing', async () => {
    const { user, calls } = show(['user.manageroles'])
    await openPage(user, 'integrations')
    expect(main().getByText('You cannot see this state')).toBeInTheDocument()
    expect(main().getAllByText('Not connected')).toHaveLength(4)
    expect(calls.some((c) => /marketing|live-map/.test(c.path))).toBe(false)
    await user.click(main().getByRole('button', { name: 'New API key' }))
    expect(within(screen.getByRole('dialog', { name: 'New API key' })).getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})
