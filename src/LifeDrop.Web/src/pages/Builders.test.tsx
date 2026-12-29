import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { answerAsk } from '../test-ask.ts'
import App from '../App.tsx'
import { ApiClient } from '../api/client.ts'
import { iraqToday, type FormField, type KpiReport, type Me, type PlatformAuditEntry, type SavedReport, type Tenant } from '../api/admin.ts'

vi.mock('../components/LiveMapView.tsx', () => ({ LiveMapView: () => <div aria-label="Map" /> }))   // jsdom has no WebGL, so a real map fails as soon as it opens

type Call = { method: string; path: string; body: unknown }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

// Fake API: GET routes return the given data; other methods return 204 unless overridden.
function server(me: Me, data: Record<string, unknown>, posts: Record<string, Response> = {}) {
  const calls: Call[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('https://api.test', '')
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (path === '/auth/refresh') return json({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' })
    if (path === '/me') return json(me)
    if (method !== 'GET') return posts[`${method} ${path}`] ?? new Response(null, { status: 204 })
    return path in data ? json(data[path]) : json({ code: 'NOT_FOUND' }, 404)
  }) as typeof fetch
  sessionStorage.clear()
  sessionStorage.setItem('lifedrop.refresh', 'r0')
  sessionStorage.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: me.email }))
  return { api: new ApiClient('https://api.test', fetcher, sessionStorage), calls }
}

const sent = (calls: Call[]) => calls.filter((c) => c.method !== 'GET' && c.path !== '/auth/refresh')
const me = (permissions: string[]): Me => ({ id: 'm', email: 'manager@t1', roles: ['SalesManager'], permissions })

const field = (id: string, key: string, over: Partial<FormField> = {}): FormField => ({
  id, key, type: 'text', appliesTo: 'all', labelEn: `Label ${key}`, labelCkb: null, labelAr: null, labelFa: null, options: [], isRequired: false, sortOrder: 0, isActive: true, ...over,
})

afterEach(() => vi.restoreAllMocks())

describe('form builder screen (step 3.2)', () => {
  it('only shows the tab with forms.manage, adds a choice field and switches one off', async () => {
    const { api: noForms } = server(me(['customers.read']), {})
    const view = render(<App api={noForms} />)
    expect(await screen.findByRole('button', { name: 'Customers' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Visit forms' })).not.toBeInTheDocument()
    view.unmount()

    const { api, calls } = server(me(['forms.manage']), { '/form-fields': [field('f1', 'notes'), field('f2', 'rating', { type: 'choice', options: ['good', 'bad'], isRequired: true })] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Visit forms' }))
    expect(await screen.findByText('Label notes')).toBeInTheDocument()
    expect(screen.getByText('good · bad')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add field' }))
    const form = within(screen.getByRole('dialog', { name: 'Add field' }))
    await user.type(form.getByLabelText('Key (a-z, 0-9, _)'), 'rating2')
    await user.selectOptions(screen.getByLabelText('Type'), 'choice')
    await user.selectOptions(screen.getByLabelText('Visit type'), 'doctor')
    await user.type(screen.getByLabelText('Label (English)'), 'Rating')
    await user.type(screen.getByLabelText('Choices (separated by commas)'), 'good, bad , neutral,')
    await user.click(form.getByLabelText('Required'))
    await user.click(form.getByRole('button', { name: 'Add field' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())   // saved: the window closes
    expect(sent(calls)).toEqual([
      { method: 'POST', path: '/form-fields', body: { key: 'rating2', type: 'choice', appliesTo: 'doctor', labelEn: 'Rating', labelCkb: '', labelAr: '', labelFa: '', options: ['good', 'bad', 'neutral'], isRequired: true, sortOrder: 0 } },
    ])

    const row = screen.getByText('Label notes').closest('tr')!
    await user.click(within(row).getByRole('button', { name: 'Deactivate' }))
    await user.click(within(row).getByRole('button', { name: 'Make required' }))
    expect(sent(calls).slice(1)).toEqual([
      { method: 'PUT', path: '/form-fields/f1', body: { isActive: false } },
      { method: 'PUT', path: '/form-fields/f1', body: { isRequired: true } },
    ])
  })
})

describe('the window for a new visit field (step 5.144)', () => {
  it('stays open with the typed text and the error when the server refuses it', async () => {
    const { api } = server(me(['forms.manage']), { '/form-fields': [] }, { 'POST /form-fields': json({ code: 'CONFLICT' }, 409) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Visit forms' }))
    await user.click(await screen.findByRole('button', { name: 'Add field' }))
    const form = within(screen.getByRole('dialog', { name: 'Add field' }))
    await user.type(form.getByLabelText('Key (a-z, 0-9, _)'), 'rating')
    await user.type(form.getByLabelText('Label (English)'), 'Rating')
    await user.click(form.getByRole('button', { name: 'Add field' }))
    expect(await form.findByRole('alert')).toBeInTheDocument()
    expect(form.getByLabelText('Key (a-z, 0-9, _)')).toHaveValue('rating')
  })
})

describe('saved reports (step 3.2)', () => {
  const empty: KpiReport = { from: '2026-10-01', to: '2026-10-05', total: { userId: '', email: null, teamName: null, counts: { visitsPlanned: 0, visitsCompleted: 0, visitsFailed: 0, delayBase: 0, delayedVisits: 0, newCustomers: 0, approvedNewCustomers: 0, orders: 0, ordersDelivered: 0, ordersDeliveryFailed: 0, orderTotals: [], followUpBase: 0, followUpsOverdue: 0 }, rates: { visitCompletion: null, visitFailure: null, delay: null, orderDelivery: null, followUpOverdue: null } }, users: [], alerts: [] }
  const saved: SavedReport = { id: 's1', name: 'Weekly KPIs', range: 'last_7_days', from: null, to: null, regionId: null, teamId: null, customerType: null, createdAt: '2026-10-05T06:00:00Z',
    schedule: { frequency: 'weekly', weekday: 1, dayOfMonth: null, hour: 8, isActive: true, nextRunAt: '2026-10-12T05:00:00Z', lastRunAt: null } }

  it('saves the filters with a schedule, runs, pauses and deletes a report', async () => {
    const data = { [`/reports/kpis?from=${iraqToday().slice(0, 8)}01&to=${iraqToday()}`]: empty, '/regions': [], '/teams': [], '/saved-reports': [saved] }
    const { api, calls } = server(me(['reports.read']), data, { 'POST /saved-reports/s1/run': json({ run: { id: 'r1', reportId: 's1', trigger: 'manual', status: 'ok', errorCode: null, from: '2026-09-28', to: '2026-10-04', ranAt: '2026-10-05T06:00:00Z' }, report: { ...empty, from: '2026-09-28', to: '2026-10-04' } }) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Reports' }))
    await user.click(screen.getByRole('tab', { name: 'Saved reports' }))
    expect(await screen.findByText('Weekly KPIs')).toBeInTheDocument()
    expect(screen.getByText(/Next run: .*12\/10\/2026, 08:00/)).toBeInTheDocument()   // 05:00 UTC is the chosen hour, 8 in Iraq

    await user.click(screen.getByRole('button', { name: 'New saved report' }))
    expect(screen.getByText('Region: All · Team: All · Customer type: All')).toBeInTheDocument()   // the window says what is saved

    await user.type(screen.getByLabelText('Report name'), 'Daily')
    await user.selectOptions(screen.getByLabelText('Period'), 'yesterday')
    await user.selectOptions(screen.getByLabelText('Schedule'), 'weekly')
    await user.selectOptions(screen.getByLabelText('Day of the week'), '3')
    await user.clear(screen.getByLabelText('Hour (Iraq time)'))
    await user.type(screen.getByLabelText('Hour (Iraq time)'), '7')
    await user.click(screen.getByRole('button', { name: 'Save this report' }))
    expect(sent(calls)).toEqual([{ method: 'POST', path: '/saved-reports', body: { name: 'Daily', range: 'yesterday', schedule: { frequency: 'weekly', hour: 7, isActive: true, weekday: 3 } } }])

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'Run now' }))
    expect(await screen.findByText('Result of a saved report')).toBeInTheDocument()   // the result opens in the first tab and says what it is
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('2026-09-28 – 2026-10-04')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to the filters above' }))
    await waitFor(() => expect(screen.queryByText('Result of a saved report')).not.toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: 'Saved reports' }))
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await answerAsk()
    expect(sent(calls).slice(1)).toEqual([
      { method: 'POST', path: '/saved-reports/s1/run', body: {} },
      { method: 'PUT', path: '/saved-reports/s1', body: { name: 'Weekly KPIs', range: 'last_7_days', schedule: { frequency: 'weekly', weekday: 1, hour: 8, isActive: false } } },
      { method: 'DELETE', path: '/saved-reports/s1', body: undefined },
    ])
  })
})

describe('companies screen (step 3.1)', () => {
  const tenants: Tenant[] = [
    { id: 't0', code: 'platform', name: 'Platform', isActive: true, users: 1, activeUsers: 1 },
    { id: 't1', code: 'acme', name: 'Acme', isActive: true, users: 3, activeUsers: 2 },
  ]
  const log: PlatformAuditEntry[] = [{ id: 'a1', actorId: 'm', actorEmail: 'root@platform', action: 'platform.tenant_created', targetTenantId: 't1', targetTenantCode: 'acme', reason: null, detail: 'code=acme', occurredAt: '2026-10-05T06:00:00Z' }]

  it('shows the links and the QR code of a company, never for the platform company', async () => {
    const { api } = server(me(['platform.tenants.manage']), { '/platform/tenants': tenants, '/platform/audit-logs': log })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Companies' }))
    await screen.findByText('Acme')
    expect(within(screen.getByText('Platform').closest('tr')!).queryByRole('button', { name: 'Invite' })).not.toBeInTheDocument()
    await user.click(within(screen.getByText('Acme').closest('tr')!).getByRole('button', { name: 'Invite' }))
    expect(screen.getByText(`${window.location.origin}/join.html?company=acme`)).toBeInTheDocument()
    expect(screen.getByText(`${window.location.origin}/?company=acme`)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /QR code of the app link of company acme/ }).querySelector('svg')).not.toBeNull()
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[1]!)
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/join.html?company=acme`)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
    await user.click(within(screen.getByText('Acme').closest('tr')!).getByRole('button', { name: 'Invite' }))
    expect(screen.queryByText(`${window.location.origin}/join.html?company=acme`)).not.toBeInTheDocument()   // closes again
  })

  it('creates, switches off and reads another company with a reason', async () => {
    const { api, calls } = server(me(['platform.tenants.manage']), { '/platform/tenants': tenants, '/platform/audit-logs': log, '/platform/tenants/t1/audit-logs?reason=support%20ticket%204711': [{ id: 'e1', actorId: 'u', actorEmail: 'rep@acme', action: 'payment.recorded', entityId: 'p-1', occurredAt: '2026-10-05T05:00:00Z' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Companies' }))
    expect(await screen.findByText('Acme')).toBeInTheDocument()
    expect(screen.getByText('root@platform')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'New company' }))
    await user.type(screen.getByLabelText('Company code'), 'newco')
    await user.type(screen.getByLabelText('Name'), 'New Co')
    await user.type(screen.getByLabelText('Manager email'), 'boss@newco.test')
    await user.type(screen.getByLabelText('Manager password (at least 12 characters)'), 'a-long-password-1')
    await user.click(screen.getByRole('button', { name: 'Create company' }))
    expect(sent(calls)).toEqual([{ method: 'POST', path: '/platform/tenants', body: { code: 'newco', name: 'New Co', managerEmail: 'boss@newco.test', managerPassword: 'a-long-password-1' } }])

    const acme = screen.getByText('Acme').closest('tr')!
    await user.click(within(acme).getByRole('button', { name: 'Deactivate' }))
    await answerAsk(['unpaid invoice'])
    expect(within(screen.getByText('Platform').closest('tr')!).queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument()   // the platform company stays on
    expect(sent(calls).slice(1)).toEqual([{ method: 'PUT', path: '/platform/tenants/t1', body: { isActive: false, reason: 'unpaid invoice' } }])

    await user.selectOptions(screen.getByLabelText('Company'), 't1')
    await user.type(screen.getByLabelText('Reason for reading (at least 10 characters; it is recorded)'), 'support ticket 4711')
    await user.click(screen.getByRole('button', { name: 'Read' }))
    expect(await screen.findByText('payment.recorded')).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/platform/tenants/t1/audit-logs?reason=support%20ticket%204711')).toBe(true)
  })
})

describe('wall screen (step 3.9)', () => {
  it('shows totals only, no names, and keeps the on-shift count behind the tracking permission', async () => {
    const today = iraqToday()
    const counts = { visitsPlanned: 10, visitsCompleted: 7, visitsFailed: 1, delayBase: 0, delayedVisits: 0, newCustomers: 0, approvedNewCustomers: 0, orders: 3, ordersDelivered: 1, ordersDeliveryFailed: 1, orderTotals: [{ currency: 'IQD', total: 5000 }], followUpBase: 4, followUpsOverdue: 1 }
    const row = { userId: 'u1', email: 'secret.rep@t1', teamName: 'Team A', counts, rates: { visitCompletion: 70, visitFailure: 10, delay: null, orderDelivery: 50, followUpOverdue: 25 } }
    const report: KpiReport = { from: today, to: today, total: { ...row, userId: '', email: null, teamName: null }, users: [row], alerts: [] }
    const entry = { userId: 'u1', email: 'secret.rep@t1', teamName: 'Team A', shiftStartedAt: '2026-10-05T05:00:00Z', lastUpdateAt: '2026-10-05T06:00:00Z', isLive: true, precise: true, latitude: 36.19, longitude: 44.0, accuracyMeters: 8, isMocked: false, lastCustomerName: 'Shifa Pharmacy', lastVisitAt: null }
    const data = { [`/reports/kpis?from=${today}&to=${today}`]: report, '/live-map': [entry, { ...entry, userId: 'u2', isLive: false }] }
    const user = userEvent.setup()

    const { api } = server(me(['reports.read', 'tracking.summary']), data)
    const view = render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Wall screen' }))
    expect(await screen.findByText('70%')).toBeInTheDocument()
    expect(screen.getByText('7 of 10')).toBeInTheDocument()
    expect(screen.getByText('5,000 IQD')).toBeInTheDocument()
    expect(screen.getByText('1 live of 2')).toBeInTheDocument()
    expect(screen.getByText(/Totals only: no names/)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('secret.rep@t1')   // privacy: nobody is named on the wall
    expect(document.body.textContent).not.toContain('Shifa Pharmacy')
    expect(document.body.textContent).not.toContain('36.19')
    view.unmount()

    const { api: noTracking } = server(me(['reports.read']), data)
    render(<App api={noTracking} />)
    await user.click(await screen.findByRole('button', { name: 'Wall screen' }))
    expect(await screen.findByText('70%')).toBeInTheDocument()
    expect(screen.queryByText('On shift now')).not.toBeInTheDocument()
  })
})
