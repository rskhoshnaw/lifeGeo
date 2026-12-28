import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App.tsx'
import { iraqToday } from '../api/admin.ts'
import { ApiClient } from '../api/client.ts'
import { placement } from '../components/nav.ts'

const searchBox = /^(Go to a page|Search pages and records)…$/   // the second when the user may read customers, orders or products

vi.mock('../components/LiveMapView.tsx', () => ({ LiveMapView: () => <p>map</p> }))

// The rule of the pages "under construction" (docs/PLANNED-FEATURES.md, section 2), checked through the whole app: the link and the label are there, what has no
// server side is off, a user without the permission does not see it, and no request goes to a route that the server does not have.
const today = iraqToday()
const iqd = (total: number) => [{ currency: 'IQD', total }]
const counts = { visitsPlanned: 10, visitsCompleted: 6, orders: 4, ordersDelivered: 2, orderTotals: iqd(1000), paymentsConfirmed: iqd(300), paymentsWaiting: [], returnsApproved: 1, returnTotals: iqd(100), netSales: iqd(900) }
const order = { id: 'o1', number: 'ORD-1', customerId: 'c1', customerCode: 'C1', customerName: 'Shifa', warehouseId: 'w1', warehouseName: 'Main', createdByEmail: 'rep@t1', status: 'on_the_way', currency: 'IQD', total: 950, grossTotal: 1000, discountPercent: 5, createdAt: '2026-12-20T08:00:00Z', finalizedAt: '2026-12-20T09:00:00Z', paymentType: 'cash', invoiceNumber: 10007, invoiceYear: 2026, note: null, history: [{ status: 'placed', actorEmail: 'rep@t1', note: null, at: '2026-12-20T08:00:00Z' }],
  items: [{ lineNo: 1, productId: 'p', productCode: 'P1', productName: 'Saline', unit: 'box', quantity: 10, bonus: 2, unitPrice: 100, lineTotal: 1000, batchNumber: 'B1', expiryDate: '2027-01-01' }] }
const payment = { id: 'pay1', number: 'PAY-1', customerId: 'c1', customerCode: 'C1', customerName: 'Shifa', method: 'cash', direction: 'in', amount: 200, currency: 'IQD', status: 'collected', createdAt: '2026-12-20T08:00:00Z', history: [] }
const customer = { id: 'c1', type: 'pharmacy', code: 'C1', name: 'Shifa', status: 'located', phone: '07501234567', address: 'Street 1', approvalStatus: 'approved', createdAt: '2026-12-01T08:00:00Z' }

type Over = Record<string, unknown>
const routes = (over: Over): [RegExp, unknown][] => [
  ...Object.entries(over).map(([k, v]) => [new RegExp(k), v] as [RegExp, unknown]),
  [/^\/company-config/, { industry: 'pharma', hiddenModules: [], texts: {}, name: 'Demo Pharma', supportPhone: '07700000000' }],
  [/^\/(notifications\/unread-count|alerts\/count)/, { count: 0, new: 2 }],
  [/^\/reports\/kpis/, { total: { counts, rates: { visitCompletion: 60 } }, users: [{ userId: 'u1', email: 'rep@t1', teamName: null, counts, rates: { visitCompletion: 60 } }], alerts: [] }],
  [/^\/reports\/kpi-compare/, null],   // null = 404
  [/^\/reports\/sales/, { rows: [{ id: '1', name: 'Erbil', orders: 4, ordersDelivered: 2, orderTotals: iqd(1000), returnsApproved: 1, returnTotals: iqd(100), netSales: iqd(900) }, { id: '2', name: 'Duhok', orders: 9, ordersDelivered: 0, orderTotals: iqd(500), returnsApproved: 0, returnTotals: [], netSales: iqd(500) }] }],
  [/^\/reports\/daily-cash/, [{ day: today, currency: 'IQD', cashSales: 400, creditSales: 600, received: 300, paidOut: 0 }]],
  [/^\/orders\/export/, 'status,currency'], [/^\/orders\/o1/, order], [/^\/orders(\?|$)/, [order]], [/^\/warehouse\/orders/, [{ ...order, status: 'placed' }]],
  [/^\/payments\/pay1$/, payment], [/^\/payments(\?|$)/, [payment]], [/^\/returns/, []], [/^\/customer-approvals/, []],
  [/^\/customers\/c1\/balance/, { customerId: 'c1', items: [{ currency: 'IQD', delivered: 0, confirmed: 0, collected: 0, balance: 700, returned: 0 }] }],
  [/^\/customers\/c1$/, customer], [/^\/customers\/map/, [{ id: 'c1', code: 'C1', name: 'Shifa', type: 'pharmacy', latitude: 36.1, longitude: 44.2, geofenceRadiusMeters: 50 }]], [/^\/customers\?/, [customer]],
  [/^\/users/, [{ id: 'u1', email: 'rep@t1', roles: [] }]],
  [/^\/visit-plan\?/, [{ id: 'v1', userId: 'u1', customerId: 'c0', customerName: 'Hayat', customerCode: 'C0', status: 'Completed', plannedTime: null }, { id: 'v2', userId: 'u1', customerId: 'c1', customerName: 'Shifa', customerCode: 'C1', status: 'Planned', plannedTime: '10:30:00' }]],
  [/^\/live-map/, [{ userId: 'u1', email: 'rep@t1', teamName: null, shiftStartedAt: new Date().toISOString(), lastUpdateAt: new Date().toISOString(), isLive: true, precise: true, latitude: 36, longitude: 44, isMocked: false, lastCustomerName: null, lastVisitAt: null, health: { locationServices: false } }]],
  [/^\/marketing\/status/, { whatsAppApi: false }], [/^\/channels/, { enabled: false, botUsername: null, telegramLinked: false }], [/^\/settings\/shift-alerts/, { shiftWindowHours: 3, stationaryMinutes: 30 }],
  [/^\/(audit-logs|client-errors|warehouses\/stock|warehouses\/expiring|orders\/delivery-issues|regions|alerts)/, []],
]

async function openPanel(permissions: string[], over: Over = {}) {
  const calls: string[] = []
  const unknown: string[] = []
  sessionStorage.clear()
  sessionStorage.setItem('lifedrop.refresh', 'r')
  sessionStorage.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: 'm@t1' }))
  const api = new ApiClient('https://api.test', (async (input: RequestInfo | URL) => {
    const path = String(input).replace('https://api.test', '')
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
    if (path.startsWith('/auth/')) return json({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' })
    if (path === '/me') return json({ id: 'm', email: 'm@t1', roles: [], permissions })
    calls.push(path)
    const hit = routes(over).find(([r]) => r.test(path))
    if (!hit) unknown.push(path)
    return hit?.[1] ? json(hit[1]) : new Response(null, { status: 404 })
  }) as typeof fetch, sessionStorage)
  const user = userEvent.setup()
  render(<App api={api} />)
  await screen.findByRole('button', { name: searchBox })
  await waitFor(() => expect(calls.some((c) => c.startsWith('/company-config'))).toBe(true))
  return { user, calls, unknown }
}
type Panel = Awaited<ReturnType<typeof openPanel>>
const main = () => within(screen.getByRole('main'))
async function find({ user }: Panel, name: string) {
  await user.click(screen.getByRole('button', { name: searchBox }))
  await user.type(screen.getByRole('combobox', { name: searchBox }), name)
  return screen.queryAllByRole('option').filter((o) => o.textContent?.startsWith(name))
}
async function go(panel: Panel, name: string) {
  const [option] = await find(panel, name)
  await panel.user.click(option!)
  await main().findByRole('heading', { name, level: 2 })
}
const tab = (panel: Panel, name: string | RegExp) => panel.user.click(main().getByRole('tab', { name }))
const off = (name: string | RegExp) => expect(main().getByRole('button', { name })).toBeDisabled()

const everything = ['reports.read', 'payments.manage', 'payments.read', 'payments.record', 'warehouses.manage', 'customers.approve', 'customers.read', 'returns.approve', 'orders.finalize', 'orders.read', 'orders.create', 'user.manageroles', 'visits.write', 'warehouse.work', 'tracking.read', 'alerts.read', 'alerts.handle', 'marketing.use', 'client_errors.read']
const pages: { id: string; name: string; needs: string; tabs: string[]; first: (p: Panel) => Promise<void> | void }[] = [
  { id: 'approvals', name: 'Approvals', needs: 'returns.approve', tabs: ['All', 'Purchase order', 'Supplier payment', 'Journal voucher', 'Order discount', 'Stock correction'], first: async (p) => { await tab(p, 'Purchase order'); expect(within(main().getByRole('tabpanel')).getByText('Nothing here yet: this part is not built.')).toBeInTheDocument() } },
  { id: 'purchasing', name: 'Purchasing & suppliers', needs: 'warehouses.manage', tabs: ['Purchase orders', 'Suppliers', 'Goods receipts', 'Bills & returns'], first: () => off('Download list') },
  { id: 'accounting', name: 'Accounting overview', needs: 'payments.manage', tabs: ['Overview', 'Receivables', 'Payables', 'Cash & bank', 'Cheques', 'Journal vouchers', 'Expenses'], first: () => off('Match with the bank') },
  { id: 'statements', name: 'Financial statements', needs: 'reports.read', tabs: ['Profit & loss', 'Balance sheet', 'Cash flow', 'Trial balance'], first: () => off('Excel (CSV)') },
  { id: 'documents', name: 'Documents', needs: 'orders.finalize', tabs: ['Invoice', 'Delivery note', 'Purchase order & receipt', 'Payment voucher', 'Customer statement', 'Credit note'], first: () => off('Send by e-mail') },
  { id: 'advancedReports', name: 'Advanced reports', needs: 'reports.read', tabs: ['Sales & collection', 'Debts by age', 'Stock value', 'Expiry & batches', 'People', 'Delivery', 'Profitability'], first: async (p) => { await tab(p, 'Profitability'); off('Excel (CSV)') } },
  { id: 'bi', name: 'Business intelligence', needs: 'reports.read', tabs: [], first: () => expect(main().getByRole('radio', { name: /Margin %/ })).toBeDisabled() },
  { id: 'mobileField', name: 'Field workspace', needs: 'visits.write', tabs: ['Visitor', 'Driver', 'Warehouse', 'Manager'], first: async (p) => { await tab(p, 'Warehouse'); off('Scan a barcode') } },
  { id: 'systemSettings', name: 'System settings', needs: 'user.manageroles', tabs: ['Company & tax', 'Currency & fiscal year', 'Invoice & barcodes', 'WhatsApp & SMS', 'GPS rules'], first: () => off('Save settings') },
  { id: 'integrations', name: 'Integrations', needs: 'user.manageroles', tabs: ['Messages', 'GPS', 'Payment & bank', 'Files', 'Other programs'], first: () => off('Connect') },
]

describe('pages under construction (docs/PLANNED-FEATURES.md)', () => {
  it('covers every page that the menu marks as planned', () => {
    expect(pages.map((p) => p.id).sort()).toEqual(Object.keys(placement).filter((id) => placement[id]!.planned).sort())
  })

  it.each(pages)('$id: link, label, every tab, switched-off part, only real routes', async ({ id, name, tabs, first }) => {
    const panel = await openPanel(everything)
    expect(screen.getAllByRole('button', { name: (label) => label.replace(/\s/g, '') === `${name}Under construction`.replace(/\s/g, ''), hidden: true }).length).toBe(1)
    await go(panel, name)
    expect(main().getAllByText('Under construction').length).toBeGreaterThan(0)
    expect(main().getAllByRole('note')[0]).toHaveTextContent(/server side is built/)
    expect(main().queryAllByRole('tab').map((x) => x.textContent!.replace(/\d+\+?$/, ''))).toEqual(tabs)
    await first(panel)
    for (const label of tabs) await tab(panel, label === 'All' ? /^All/ : label)
    expect(panel.unknown, id).toEqual([])
  })

  it.each(pages)('$id: visible with $needs, hidden without a permission', async ({ name, needs }) => {
    const without = await openPanel(['samples.read'])
    expect(await find(without, name)).toHaveLength(0)
    cleanup()
    const allowed = await openPanel([needs])
    expect(await find(allowed, name)).toHaveLength(1)
  })

  it('purchasing asks the server for nothing and its form cannot be saved', async () => {
    const panel = await openPanel(everything)
    await go(panel, 'Purchasing & suppliers')
    const before = panel.calls.length
    await panel.user.click(main().getByRole('button', { name: 'New purchase order' }))
    const form = within(screen.getByRole('dialog', { name: 'New purchase order' }))
    expect(form.getByRole('combobox', { name: 'Supplier' })).toBeDisabled()
    expect(form.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(form.getByRole('note')).toHaveTextContent('This form shows the design only.')
    expect(panel.calls.slice(before)).toEqual([])
  })

  it('statements show a dash for every number', async () => {
    const panel = await openPanel(everything)
    await go(panel, 'Financial statements')
    expect(main().getByRole('table', { name: 'Profit & loss' }).textContent).not.toMatch(/\d/)
  })

  it('fills the invoice from the order and prints it', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const panel = await openPanel(everything)
    await go(panel, 'Documents')
    off('Print / save as PDF')
    await main().findByRole('option', { name: /ORD-1/ })
    await panel.user.selectOptions(main().getByRole('combobox', { name: 'Choose a record' }), 'o1')
    const sheet = within(main().getByRole('article', { name: 'The sheet' }))
    expect(await sheet.findByText('10007 / 2026')).toBeInTheDocument()
    expect(sheet.getByText('Demo Pharma')).toBeInTheDocument()
    expect(sheet.getByText('\u2066950 IQD\u2069')).toBeInTheDocument()
    await panel.user.click(main().getByRole('button', { name: 'Print / save as PDF' }))
    expect(print).toHaveBeenCalled()
    expect(document.body).toHaveClass('print-paper')
    window.dispatchEvent(new Event('afterprint'))
    expect(document.body).not.toHaveClass('print-paper')
    print.mockRestore()
  })

  it.each([
    ['without an invoice number', { invoiceNumber: null }, /not finalized/],
    ['with hidden prices', { pricesHidden: true, total: 0, grossTotal: 0 }, /may not see the prices/],
  ])('does not print an invoice %s', async (_, change, reason) => {
    const panel = await openPanel(everything, { '^/orders/o1': { ...order, ...change } })
    await go(panel, 'Documents')
    await main().findByRole('option', { name: /ORD-1/ })
    await panel.user.selectOptions(main().getByRole('combobox', { name: 'Choose a record' }), 'o1')
    expect(await main().findByText(reason)).toBeInTheDocument()
    off('Print / save as PDF')
  })

  it('reports: sales by city are real, collected money is a dash', async () => {
    const panel = await openPanel(everything)
    await go(panel, 'Advanced reports')
    const row = (await main().findByRole('cell', { name: 'Erbil' })).closest('tr')!
    expect([...row.cells].map((c) => c.textContent)).toEqual(['Erbil', '4', '1,000', '100', '900', '—', '—', '—'])
  })

  it('business intelligence orders the bars by the chosen number and divides only one currency', async () => {
    const panel = await openPanel(everything)
    await go(panel, 'Business intelligence')
    const names = () => main().getAllByRole('listitem').map((l) => l.textContent)
    await waitFor(() => expect(names()).toEqual(['Erbil\u20661,000 IQD\u2069', 'Duhok\u2066500 IQD\u2069']))
    expect(main().getByRole('group', { name: 'Average order' })).toHaveTextContent('250 IQD')
    await panel.user.click(main().getByRole('radio', { name: 'Orders' }))
    expect(names()).toEqual(['Duhok9', 'Erbil4'])
    await panel.user.click(main().getByRole('button', { name: 'USD' }))
    expect(main().getByRole('group', { name: 'Average order' })).toHaveTextContent('—Orders in two currencies cannot be averaged')
  })

  it('field workspace shows the next customer and what is wrong with the phone', async () => {
    const panel = await openPanel(everything)
    await go(panel, 'Field workspace')
    await main().findByRole('option', { name: 'rep@t1' })
    await panel.user.selectOptions(main().getByRole('combobox', { name: 'Person' }), 'u1')
    expect(main().getByRole('progressbar', { name: 'Visits done' })).toHaveAttribute('aria-valuenow', '1')
    expect(main().getByText('C1 · Shifa')).toBeInTheDocument()
    expect(await main().findByRole('link', { name: 'Way on the map' })).toHaveAttribute('href', expect.stringContaining('destination=36.1,44.2'))
    expect(main().getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:07501234567')
    expect(main().getByText('Location services are off')).toBeInTheDocument()
    off('Check in')
  })

  it('system settings: who may not handle alerts reads the shift rules but cannot change them', async () => {
    const panel = await openPanel(['user.manageroles', 'alerts.read'])
    await go(panel, 'System settings')
    await tab(panel, 'GPS rules')
    expect(await main().findByText('30')).toBeInTheDocument()
    expect(main().queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })
})
