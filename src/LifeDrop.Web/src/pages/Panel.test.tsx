import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { answerAsk } from '../test-ask.ts'
import App from '../App.tsx'
import { ApiClient } from '../api/client.ts'
// WebGL is not available in jsdom: the map of the customer card is replaced by an empty box.
vi.mock('../components/LiveMapView.tsx', () => ({ LiveMapView: () => <div aria-label="Map" /> }))   // jsdom has no WebGL, so a real map fails as soon as it opens
vi.mock('../components/CustomerLocationMap.tsx', () => ({ CustomerLocationMap: () => <div aria-label="Customer map" /> }))
import { iraqToday, type Customer, type Place, type Device, type Me, type PlannedVisit, type UserSummary } from '../api/admin.ts'

type Call = { method: string; path: string; body: unknown }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

// Fake API: GET routes return the given data; other methods return 204 unless overridden.
function server(me: Me, data: Record<string, unknown>, posts: Record<string, Response> = {}) {
  const calls: Call[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('https://api.test', '')
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
    if (path === '/auth/refresh') return json({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' })
    if (path === '/me') return json(me)
    if (method !== 'GET') return posts[path]?.clone() ?? new Response(null, { status: 204 })
    return path in data ? json(data[path]) : json({ code: 'NOT_FOUND' }, 404)
  }) as typeof fetch
  sessionStorage.clear()
  sessionStorage.setItem('lifedrop.refresh', 'r0')
  sessionStorage.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: me.email }))
  return { api: new ApiClient('https://api.test', fetcher, sessionStorage), calls }
}

const manager: Me = { id: 'm', email: 'manager@t1', roles: ['SalesManager'], permissions: ['customers.approve', 'customers.read', 'device.approve', 'sessions.kill', 'user.manageroles'] }
const rep: UserSummary = { id: 'u1', email: 'rep@t1', roles: ['SalesRep'], teamId: 't', teamName: 'Team A', regionId: 'r', activeSessions: 2, isActive: true }
const device = (id: string, status: Device['status']): Device => ({ id, userId: 'u1', userEmail: 'rep@t1', label: `Phone ${id}`, platform: 'android', appVersion: '1.0', status, registeredAt: '2026-10-04T08:00:00Z' })
const customer: Customer = { id: 'c1', type: 'pharmacy', code: 'P-1', name: 'Shifa', status: 'located', createdAt: '2026-10-04T08:00:00Z', regionId: 'r', approvalStatus: 'pending', phone: null, address: null, placeId: null, placePath: null, priority: 'normal' }

const visit = (id: string, status: string): PlannedVisit => ({ id, userId: 'u1', customerId: 'c1', status, exceptionReason: null, scheduleDate: '2026-10-04', visitType: 'pharmacy', priority: 'normal', plannedTime: '09:00:00', isUnplanned: false, customerName: 'Shifa', customerCode: 'P-1', assigneeEmail: 'rep@t1', sortOrder: null, postponeCount: 0, postponeReason: null, windowStatus: 'none', customerPriority: 'normal' })

const place = (id: string, kind: Place['kind'], name: string, parentId: string | null = null, status: Place['status'] = 'active', mergedInto: string | null = null, childCount = 0): Place =>
  ({ id, parentId, kind, name, nameCkb: null, nameAr: null, nameEn: null, status, mergedInto, childCount })

const posts = (calls: Call[]) => calls.filter((c) => c.method !== 'GET' && c.path !== '/auth/refresh' && c.path !== '/customers/figures')

afterEach(() => vi.restoreAllMocks())

describe('panel management screens', () => {
  it('shows only the tabs the user has permissions for', async () => {
    const { api } = server({ id: 'x', email: 'finance@t1', roles: ['FinanceManager'], permissions: ['audit.read', 'customers.read'] }, {})
    render(<App api={api} />)
    expect(await screen.findByRole('button', { name: 'Customers' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Users' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Devices' })).not.toBeInTheDocument()
  })

  it('approves and blocks devices and shows a server refusal', async () => {
    const { api, calls } = server(manager, { '/devices?status=pending': [device('d1', 'pending')] }, { '/devices/d1/block': json({ code: 'FORBIDDEN' }, 403) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Devices' }))
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    await user.click(screen.getByRole('button', { name: 'Block' }))
    await answerAsk()
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission for this action.')
    expect(posts(calls).map((c) => c.path)).toEqual(['/devices/d1/approve', '/devices/d1/block'])
  })

  it('gives a device a label in a pop-up and shows the devices of another status', async () => {
    const { api, calls } = server(manager, { '/devices?status=pending': [device('d1', 'pending')], '/devices?status=approved': [device('d2', 'approved')] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Devices' }))
    await user.click(await screen.findByRole('button', { name: 'Label' }))
    await user.type(screen.getByRole('textbox', { name: /^Label shown on the map for Phone d1/ }), ' Karwan ')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(posts(calls)).toEqual([{ method: 'PUT', path: '/devices/d1/label', body: { label: 'Karwan' } }])
    await user.click(screen.getByRole('tab', { name: 'Approved' }))
    expect(await screen.findByText(/Phone d2/)).toBeInTheDocument()
  })

  it('ends sessions only after confirmation and assigns a role', async () => {
    const { api, calls } = server(manager, { '/users': [rep], '/roles': [{ id: 'r1', name: 'SalesRep', dataScope: 'own' }, { id: 'r2', name: 'Supervisor', dataScope: 'region' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Users' }))
    const row = (await screen.findByText('rep@t1')).closest('tr')!
    await user.click(within(row).getByRole('button', { name: 'End sessions' }))
    await answerAsk(null)
    expect(posts(calls)).toEqual([])
    await user.click(within(row).getByRole('button', { name: 'End sessions' }))
    await answerAsk()
    // The rep already has SalesRep, so only Supervisor is offered
    await user.click(within(row).getByRole('button', { name: 'Edit rep@t1' }))
    const editor = within(screen.getByRole('dialog', { name: 'rep@t1' }))
    const select = editor.getByRole('combobox', { name: 'Role for rep@t1' })
    expect(within(select).queryByRole('option', { name: 'SalesRep' })).not.toBeInTheDocument()
    await user.selectOptions(select, 'r2')
    await user.click(editor.getByRole('button', { name: 'Assign' }))
    expect(posts(calls).map((c) => c.path)).toEqual(['/users/u1/sessions/revoke', '/users/u1/roles/r2'])
  })

  it('adds an account with a role and shows the hint', async () => {
    const { api, calls } = server(manager, { '/users': [rep], '/roles': [{ id: 'r1', name: 'SalesRep', dataScope: 'own' }, { id: 'r2', name: 'Supervisor', dataScope: 'region' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Users' }))
    await user.click(await screen.findByRole('button', { name: 'Add an account' }))
    await user.type(await screen.findByLabelText('Email'), ' new.rep@t1 ')
    await user.type(screen.getByLabelText('Password (at least 12 characters)'), 'a-long-password-1')
    await user.selectOptions(screen.getByLabelText('Role'), 'r1')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Account created')
    expect(posts(calls)).toEqual([{ method: 'POST', path: '/users', body: { email: 'new.rep@t1', password: 'a-long-password-1', roleId: 'r1' } }])
  })

  it('sends the mobile number of the new account when it is typed', async () => {
    const { api, calls } = server(manager, { '/users': [rep], '/roles': [{ id: 'r1', name: 'SalesRep', dataScope: 'own' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Users' }))
    await user.click(await screen.findByRole('button', { name: 'Add an account' }))
    await user.type(await screen.findByLabelText('Email'), 'new.rep@t1')
    await user.type(screen.getByLabelText('Password (at least 12 characters)'), 'a-long-password-1')
    await user.selectOptions(screen.getByLabelText('Role'), 'r1')
    await user.type(screen.getByLabelText('Mobile number'), ' 0770 123 4567 ')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Account created')
    expect(posts(calls)).toEqual([{ method: 'POST', path: '/users', body: { email: 'new.rep@t1', password: 'a-long-password-1', roleId: 'r1', phone: '0770 123 4567' } }])
  })

  it('changes e-mail and password, deactivates after confirmation and never offers it for oneself', async () => {
    const { api, calls } = server(manager, { '/users': [rep, { ...rep, id: manager.id, email: manager.email }], '/roles': [] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Users' }))
    const row = (await screen.findByText('rep@t1')).closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'Edit rep@t1' }))
    const editor = within(screen.getByRole('dialog', { name: 'rep@t1' }))
    await user.clear(editor.getByLabelText('Email'))
    await user.type(editor.getByLabelText('Email'), 'new@t1')
    await user.click(editor.getByRole('button', { name: 'Change e-mail' }))
    expect(editor.getByRole('button', { name: 'Set password' })).toBeDisabled()   // at least 12 characters
    await user.type(editor.getByLabelText('Password (at least 12 characters)'), 'a-long-password-2')
    await user.click(editor.getByRole('button', { name: 'Set password' }))
    await user.click(editor.getByRole('button', { name: 'Close window' }))
    await user.click(within(row).getByRole('button', { name: 'Deactivate' }))
    await answerAsk(null)
    await user.click(within(row).getByRole('button', { name: 'Deactivate' }))
    await answerAsk()
    expect(await screen.findAllByRole('button', { name: 'Deactivate' })).toHaveLength(1)
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/users/u1/email', body: { email: 'new@t1' } },
      { method: 'PUT', path: '/users/u1/password', body: { password: 'a-long-password-2' } },
      { method: 'POST', path: '/users/u1/deactivate' },
    ])
  })

  it('shows no account form to someone who cannot give roles', async () => {
    const { api } = server({ ...manager, permissions: ['sessions.kill'] }, { '/users': [rep] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Users' }))
    expect(await screen.findByText('rep@t1')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create account' })).not.toBeInTheDocument()
  })

  it('hides actions the user lacks', async () => {
    const { api, calls } = server({ ...manager, permissions: ['sessions.kill'] }, { '/users': [rep] })
    render(<App api={api} />)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Users' }))
    await screen.findByText('rep@t1')
    expect(screen.queryAllByRole('combobox').map((c) => c.getAttribute('aria-label'))).toEqual(['Language', 'Theme', 'Filter by role'])
    expect(calls.some((c) => c.path === '/roles')).toBe(false)
  })

  it('needs a note to reject a pending customer and approves with the note', async () => {
    const { api, calls } = server(manager, { '/customer-approvals': [customer], '/customers?limit=100': [{ ...customer, id: 'c2', code: 'P-2', approvalStatus: 'approved' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    expect(await screen.findByText('P-2')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /Waiting for approval/ }))
    await user.click(await screen.findByRole('button', { name: 'Reject' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Write a reason before rejecting.')
    expect(posts(calls)).toEqual([])
    await user.type(screen.getByLabelText('Note for P-1'), 'Checked')
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    expect(posts(calls)).toEqual([{ method: 'POST', path: '/customers/c1/approval', body: { decision: 'approve', note: 'Checked' } }])
  })

  it('edits a customer, archives it after confirmation and restores it from the archive', async () => {
    const staff: Me = { ...manager, permissions: [...manager.permissions, 'customers.write'] }
    const approved = { ...customer, approvalStatus: 'approved' }
    const { api, calls } = server(staff, { '/customer-approvals': [], '/customers?limit=100': [approved], '/customers?limit=100&archived=true': [{ ...approved, id: 'c9', code: 'Z-9' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: 'Edit P-1' }))
    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'Shifa 2')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await user.click(await screen.findByRole('button', { name: 'Archive P-1' }))
    await answerAsk(null)
    await user.click(screen.getByRole('button', { name: 'Archive P-1' }))
    await answerAsk()
    await user.click(screen.getByLabelText('Show archived customers'))
    await user.click(await screen.findByRole('button', { name: 'Restore Z-9' }))
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/customers/c1', body: { type: 'pharmacy', code: 'P-1', name: 'Shifa 2' } },
      { method: 'POST', path: '/customers/c1/archive' },
      { method: 'POST', path: '/customers/c9/restore' },
    ])
  })

  it('creates, reassigns and cancels visits of the chosen day', async () => {
    const planner: Me = { id: 'm', email: 'sv@t1', roles: ['Supervisor'], permissions: ['customers.read', 'visits.cancel', 'visits.write'] }
    const today = iraqToday()
    const rep2: UserSummary = { ...rep, id: 'u2', email: 'rep2@t1' }
    const { api, calls } = server(planner, {
      [`/visit-plan?scheduleDate=${today}`]: [visit('v1', 'Planned')],
      '/users': [rep, rep2],
      '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }, { ...customer, id: 'c2', code: 'P-2' }],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Visits' }))
    const row = (await screen.findByRole('cell', { name: 'rep@t1' })).closest('tr')!
    // The current assignee is not offered again
    await user.click(within(row).getByRole('button', { name: 'Edit visit: P-1' }))
    const select = within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Assignee' })
    expect(within(select).queryByRole('option', { name: 'rep@t1' })).not.toBeInTheDocument()
    await user.selectOptions(select, 'u2')
    await user.click(screen.getByRole('button', { name: 'Reassign' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(within(row).getByRole('button', { name: 'Cancel' }))
    await answerAsk([' Shop closed '])
    // Only approved customers can be planned
    await user.click(screen.getByRole('button', { name: /^New visit on/ }))
    const customerSelect = screen.getByRole('combobox', { name: 'Customer' })
    expect(within(customerSelect).queryByRole('option', { name: /P-2/ })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Assignee' }), 'u2')
    await user.selectOptions(customerSelect, 'c1')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority' }), 'high')
    await user.type(screen.getByLabelText('Planned time'), '09:30')
    await user.click(screen.getByRole('button', { name: 'Create visit' }))
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/visits/v1/assignee', body: { assignedUserId: 'u2' } },
      { method: 'POST', path: '/visits/v1/cancel', body: { reason: 'Shop closed' } },
      { method: 'POST', path: '/visits', body: { assignedUserId: 'u2', customerId: 'c1', scheduleDate: today, visitType: 'pharmacy', priority: 'high', plannedTime: '09:30:00' } },
    ])
  })

  it('hides visit actions the user or the visit state does not allow', async () => {
    const planner: Me = { id: 'm', email: 'sv@t1', roles: ['Supervisor'], permissions: ['visits.write'] }
    const { api } = server(planner, {
      [`/visit-plan?scheduleDate=${iraqToday()}`]: [visit('v1', 'Planned'), { ...visit('v2', 'Completed'), customerCode: 'P-9' }],
      '/users': [rep, { ...rep, id: 'u2', email: 'rep2@t1' }],
    })
    render(<App api={api} />)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Visits' }))
    await screen.findByText('Completed')
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Edit visit/ })).toHaveLength(1)
    // No customers.read: no create form
    expect(screen.queryByRole('button', { name: /^New visit on/ })).not.toBeInTheDocument()
  })

  it('reorders one assignee\'s day, moves a visit to another day and flags visits outside the customer hours', async () => {
    const planner: Me = { id: 'm', email: 'sv@t1', roles: ['Supervisor'], permissions: ['visits.write'] }
    const today = iraqToday()
    const other: PlannedVisit = { ...visit('v3', 'Planned'), userId: 'u2', assigneeEmail: 'rep2@t1', customerCode: 'P-3' }
    const { api, calls } = server(planner, {
      [`/visit-plan?scheduleDate=${today}`]: [
        { ...visit('v1', 'Planned'), sortOrder: 1, windowStatus: 'outside' },
        { ...visit('v2', 'Planned'), customerCode: 'P-2', sortOrder: 2, postponeCount: 2, postponeReason: 'Not there' },
        other,
        { ...visit('v4', 'Completed'), userId: 'u2', assigneeEmail: 'rep2@t1', customerCode: 'P-4' },
      ],
      '/users': [rep, { ...rep, id: 'u2', email: 'rep2@t1' }],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Visits' }))
    await screen.findByText('P-2 · Shifa')

    // Flags: outside hours, moved before
    expect(screen.getByText(/Outside the customer's visit hours/)).toBeInTheDocument()
    expect(screen.getByText(/Moved 2×/)).toHaveTextContent('Not there')

    // Each assignee has their own order: the first cannot go up, the last cannot go down, a single visit neither
    expect(screen.getByRole('button', { name: 'Move P-1 up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move P-2 down' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move P-3 up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move P-3 down' })).toBeEnabled()   // rep2 has P-3 and P-4
    await user.click(screen.getByRole('button', { name: 'Move P-1 down' }))

    // Moving to another day: only open visits; the reason prompt can be cancelled
    expect(screen.queryByRole('button', { name: 'Edit visit: P-4' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit visit: P-2' }))
    const dayInput = screen.getByLabelText('New day')
    expect(screen.getByRole('button', { name: 'Move to day' })).toBeDisabled()
    fireEvent.change(dayInput, { target: { value: '2099-10-20' } })
    await user.click(screen.getByRole('button', { name: 'Move to day' }))
    await answerAsk(null)
    expect(posts(calls).map((c) => c.path)).toEqual(['/visit-plan/order'])   // cancelled: nothing sent
    await user.click(screen.getByRole('button', { name: 'Move to day' }))
    await answerAsk([' Customer closed '])
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/visit-plan/order', body: { scheduleDate: today, visitIds: ['v2', 'v1'], assignedUserId: 'u1' } },
      { method: 'POST', path: '/visits/v2/postpone', body: { scheduleDate: '2099-10-20', reason: 'Customer closed' } },
    ])
  })

  it('imports a doctor list: checks the file first, shows the problems, imports only a clean file', async () => {
    const boss: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['customers.read', 'customers.write'] }
    const { api, calls } = server(boss, { '/customers?limit=100': [] })
    const original = api.request.bind(api)
    api.request = async (path: string, init?: RequestInit) => {
      const response = await original(path, init)   // records the call
      return path === '/customers/import-doctors' ? json({ created: 1, duplicates: 0, errors: [], dryRun: JSON.parse(String(init?.body)).dryRun }) : response
    }
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: 'Import from a file' }))
    const file = new File(['name,city\nDr. Ali,Erbil\n'], 'doctors.csv', { type: 'text/csv' })
    await user.upload(await screen.findByLabelText('Doctor list file (CSV)'), file)
    expect(await screen.findByText('The file is fine: 1 doctors will be added, 0 already exist.')).toBeInTheDocument()
    expect(posts(calls)).toHaveLength(1)
    expect(posts(calls)[0]).toMatchObject({ method: 'POST', path: '/customers/import-doctors', body: { dryRun: true } })
    await user.click(screen.getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)[1]).toMatchObject({ body: { dryRun: false, rows: [{ name: 'Dr. Ali', city: 'Erbil' }] } })
    expect(await screen.findByText('1 doctors were added, 0 already existed.')).toBeInTheDocument()
  })

  it('doctor import: a file with problems lists them and cannot be imported', async () => {
    const boss: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['customers.read', 'customers.write'] }
    const { api } = server(boss, { '/customers?limit=100': [] }, {
      '/customers/import-doctors': json({ created: 0, duplicates: 0, errors: [{ row: 2, field: 'name', code: 'required' }], dryRun: true }),
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: 'Import from a file' }))
    await user.upload(await screen.findByLabelText('Doctor list file (CSV)'), new File(['name,city\n,Erbil\n'], 'x.csv', { type: 'text/csv' }))
    expect(await screen.findByText('Row 2: name (required)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument()
  })

  it('marketing by the WhatsApp Business API: the delivery choice appears only when it is on, and an api campaign shows how each message went', async () => {
    const boss: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['marketing.use', 'marketing.manage', 'customers.read'] }
    const template = { id: 't1', name: 'Offer', body: 'Hi {name}', isActive: true, whatsAppName: 'spring_offer', whatsAppLanguage: 'ckb' }
    const campaign = { id: 'k1', name: 'Spring by API', createdAt: '2026-10-27T09:00:00Z', createdByEmail: 'sm@t1', queued: 0, sent: 1, skipped: 0, delivery: 'api', failed: 1 }
    const { api, calls } = server(boss, {
      '/marketing/templates': [template],
      '/marketing/templates?includeInactive=true': [template],
      '/marketing/status': { whatsAppApi: true },
      '/marketing/campaigns': [campaign],
      '/marketing/campaigns/k1/messages': [
        { id: 'm1', customerId: 'c1', customerName: 'Shifa', phone: '0750', message: 'Hi Shifa', status: 'sent', error: null },
        { id: 'm2', customerId: 'c2', customerName: 'Noor', phone: '0770', message: 'Hi Noor', status: 'failed', error: '400: 132001 Template name does not exist' },
      ],
    }, { '/marketing/campaigns': json({ id: 'k1', queued: 2, skippedNoPhone: 0, skippedNoConsent: 3 }, 201) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Marketing messages' }))
    expect(await screen.findByText('[spring_offer / ckb]')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'New campaign' }))
    await screen.findByRole('option', { name: /^(Offer|Spring)/ })
    await user.type(await screen.findByLabelText('Campaign name'), 'Spring by API')
    await user.selectOptions(screen.getByLabelText('Choose a template…'), 't1')
    await user.selectOptions(await screen.findByLabelText('How to send'), 'api')
    await user.click(screen.getByRole('button', { name: 'Create the queue' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/marketing/campaigns', body: { name: 'Spring by API', templateId: 't1', customerTypes: [], delivery: 'api' } })
    expect(await screen.findByText(/3 customers did not agree to WhatsApp messages/)).toBeInTheDocument()
    expect(await screen.findByText('400: 132001 Template name does not exist')).toBeInTheDocument()   // the queue of an api campaign only shows how each message went
    expect(screen.queryByRole('link', { name: 'Open WhatsApp for Noor' })).not.toBeInTheDocument()
  })

  it('customer profile: the WhatsApp consent is shown and can be given', async () => {
    const boss: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['customers.read', 'customers.write'] }
    const { api, calls } = server(boss, { '/customers?limit=100': [customer], '/customers/c1/whatsapp-consent': { optIn: false, at: null } })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: /^Quick view/ }))
    await user.click(await screen.findByRole('button', { name: 'Profile' }))
    expect(await screen.findByText('No agreement to WhatsApp messages yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'The customer agreed' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'PUT', path: '/customers/c1/whatsapp-consent', body: { optIn: true } })
  })

  it('plan templates: saves a week for a field user and applies it to the coming weeks', async () => {
    const planner: Me = { id: 'm', email: 'sv@t1', roles: ['Supervisor'], permissions: ['visits.write'] }
    const today = iraqToday()
    const { api, calls } = server(
      planner,
      { [`/visit-plan?scheduleDate=${today}`]: [], '/users': [rep], '/visit-plan/templates?assignedUserId=u1': [{ id: 'pt1', userId: 'u1', userEmail: 'rep@t1', name: 'Erbil week', customers: 5, days: 3, createdAt: '2026-10-20T08:00:00Z' }] },
      { '/visit-plan/templates/pt1/apply': json({ created: 12, skipped: 2, days: 6 }) },
    )
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Visits' }))
    await user.click(await screen.findByRole('button', { name: 'Plan templates' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Choose a field user…' }), 'u1')
    expect(await screen.findByText('Erbil week · 5 customers on 3 days')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Template name'), ' Next ')
    fireEvent.change(screen.getByLabelText('Week starts on'), { target: { value: '2026-10-19' } })
    await user.click(screen.getByRole('button', { name: 'Save the week as a template' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/visit-plan/templates', body: { name: 'Next', weekStart: '2026-10-19', assignedUserId: 'u1' } })

    fireEvent.change(screen.getByLabelText('Apply from'), { target: { value: '2099-01-04' } })
    fireEvent.change(screen.getByLabelText('Weeks'), { target: { value: '3' } })
    await user.click(screen.getByRole('button', { name: 'Apply Erbil week' }))
    expect(await screen.findByText('12 visits planned on 6 days, 2 customers left out.')).toBeInTheDocument()
    expect(posts(calls)[1]).toEqual({ method: 'POST', path: '/visit-plan/templates/pt1/apply', body: { startDate: '2099-01-04', weeks: 3 } })
  })

  it('plans from a place: shows the list first, skips what the server marks and creates only the ticked customers', async () => {
    const planner: Me = { id: 'm', email: 'sv@t1', roles: ['Supervisor'], permissions: ['visits.write'] }
    const today = iraqToday()
    const candidate = (code: string, extra: object = {}) => ({ customerId: `id-${code}`, code, name: `Name ${code}`, type: 'Pharmacy', place: 'Erbil › N1', lastVisitDate: null, windowStatus: 'none', included: true, skipReason: null, customerPriority: 'normal', ...extra })
    const preview = { matching: 3, included: 2, candidates: [candidate('C1'), candidate('C2', { lastVisitDate: '2026-09-01' }), candidate('C3', { included: false, skipReason: 'outside_hours' })] }
    const { api, calls } = server(
      planner,
      { [`/visit-plan?scheduleDate=${today}`]: [], '/users': [rep], '/places?limit=2000&kind=city': [place('p1', 'city', 'Erbil', null, 'active', null, 1)], '/places?limit=2000&parentId=p1': [place('p2', 'neighbourhood', 'N1', 'p1')] },
      { '/visit-plan/preview': json(preview), '/visit-plan/generate': json({ created: 1, skipped: 0, visitIds: ['v1'] }) },
    )
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Visits' }))
    await user.click(await screen.findByRole('button', { name: 'Plan from places' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Plan for' }), 'u1')

    // Nothing to preview before a place or region is chosen
    expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled()
    await user.selectOptions(await screen.findByRole('combobox', { name: 'City' }), 'p1')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Neighbourhood' }), 'p2')
    fireEvent.change(screen.getByLabelText('How many (empty = all)'), { target: { value: '2' } })
    await user.click(screen.getByRole('button', { name: 'Preview' }))

    expect(await screen.findByText('2 of 3 customers will get a visit')).toBeInTheDocument()
    expect(screen.getByText('closed that day')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'C3 Name C3' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'C1 Name C1' }))   // untick one
    await user.click(screen.getByRole('button', { name: 'Create 1 visits' }))

    expect(await screen.findByText('1 visits created, 0 skipped')).toBeInTheDocument()
    expect(posts(calls).map((c) => c.path)).toEqual(['/visit-plan/preview', '/visit-plan/generate'])
    expect(posts(calls)[1]!.body).toMatchObject({ assignedUserId: 'u1', scheduleDate: today, placeId: 'p2', count: 2, order: 'least_recent', respectWindows: true, customerIds: ['id-C2'] })
  })

  it('gives customers a priority: the ticked ones, or everything in a place', async () => {
    const planner: Me = { id: 'm', email: 'sv@t1', roles: ['Supervisor'], permissions: ['customers.read', 'visits.write'] }
    const { api, calls } = server(
      planner,
      { '/customers?limit=100': [{ ...customer, approvalStatus: 'approved', priority: 'low' }], '/places?limit=2000&kind=city': [place('p1', 'city', 'Erbil')] },
      { '/customers/priority': json({ updated: 2 }) },
    )
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    expect(await screen.findByRole('cell', { name: 'low' })).toBeInTheDocument()   // the customer's priority is listed

    // Nothing to apply before something is ticked or a place chosen
    await user.click(screen.getByRole('button', { name: 'Owner and priority' }))
    expect(screen.getByRole('button', { name: 'Apply to 0 ticked' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Apply to all customers of the place' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select P-1' }))
    await user.click(screen.getByRole('button', { name: 'Owner and priority (1)' }))
    await user.click(screen.getByRole('button', { name: 'Apply to 1 ticked' }))
    expect(await screen.findByText('2 customers changed')).toBeInTheDocument()

    await user.selectOptions(screen.getByRole('combobox', { name: 'Priority to set' }), 'low')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'City' }), 'p1')
    await user.click(screen.getByRole('button', { name: 'Apply to all customers of the place' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/customers/priority', body: { priority: 'high', customerIds: ['c1'] } },
      { method: 'PUT', path: '/customers/priority', body: { priority: 'low', placeId: 'p1' } },
    ])
  })

  it('products: changes the base price and deactivates from the list, sending the rest of the product unchanged', async () => {
    const seller: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['catalog.read', 'catalog.manage'] }
    const product = { id: 'pr1', code: 'PAR-500', name: 'Paracetamol 500', nameCkb: null, nameAr: null, nameEn: 'Paracetamol', unit: 'box', currency: 'IQD', basePrice: 1500, status: 'active' }
    const { api, calls } = server(seller, { '/products?': [product] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Products' }))
    await user.click(await screen.findByRole('button', { name: 'Table' }))   // the management buttons are in the table view; the gallery is the default
    await user.click(await screen.findByRole('button', { name: 'Change price PAR-500' }))
    await answerAsk([' 1750 '])
    await user.click(await screen.findByRole('button', { name: 'Deactivate PAR-500' }))
    const body = { name: 'Paracetamol 500', nameCkb: null, nameAr: null, nameEn: 'Paracetamol', unit: 'box', currency: 'IQD', basePrice: 1500 }
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/products/pr1', body: { ...body, basePrice: 1750, status: 'active' } },
      { method: 'PUT', path: '/products/pr1', body: { ...body, status: 'inactive' } },
    ])
  })

  it('products: the code can be changed in the edit form and goes to the server with the rest (step 5.100)', async () => {
    const seller: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['catalog.read', 'catalog.manage'] }
    const product = { id: 'pr1', code: 'PAR-500', name: 'Paracetamol 500', nameCkb: null, nameAr: null, nameEn: 'Paracetamol', unit: 'box', currency: 'IQD', basePrice: 1500, status: 'active' }
    const { api, calls } = server(seller, { '/products?': [product] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Products' }))
    await user.click(await screen.findByRole('button', { name: 'Table' }))
    await user.click(await screen.findByRole('button', { name: 'Edit PAR-500' }))
    const code = await screen.findByRole('textbox', { name: 'Code' })
    expect(code).toBeEnabled()                                   // it used to be fixed
    await user.clear(code)
    await user.type(code, ' PAR-501 ')
    await user.click(screen.getByRole('button', { name: 'Save product' }))
    await waitFor(() => expect(posts(calls).find((c) => c.method === 'PUT' && c.path === '/products/pr1')?.body).toMatchObject({ code: 'PAR-501', name: 'Paracetamol 500' }))
  })

  it('manages products, city prices and discounts, and reads the price a customer pays', async () => {
    const seller: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['catalog.read', 'catalog.manage', 'customers.read'] }
    const product = { id: 'pr1', code: 'PAR-500', name: 'Paracetamol 500', nameCkb: null, nameAr: null, nameEn: null, unit: 'box', currency: 'IQD', basePrice: 1500, status: 'active' }
    const cityPrice = { id: 'cp1', productId: 'pr1', cityId: 'p1', cityName: 'Erbil', price: 1800, validFrom: '2026-10-01', validTo: null }
    const discount = { id: 'd1', customerId: 'c1', productId: null, productCode: null, kind: 'percent', value: 10, validFrom: '2026-10-01', validTo: null }
    const { api, calls } = server(seller, {
      '/products?': [product],
      '/products?q=': [product],
      '/products/pr1/city-prices': [cityPrice],
      '/places?limit=2000&kind=city': [place('p1', 'city', 'Erbil')],
      '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }],
      '/customers/c1/discounts': [discount],
      '/customers/c1/prices?date=2026-10-06': [{ productId: 'pr1', code: 'PAR-500', name: 'Paracetamol 500', unit: 'box', currency: 'IQD', listPrice: 1800, listSource: 'city', discounts: [{ id: 'd1', kind: 'percent', value: 10, productId: null }], price: 1620 }],
    }, { '/products': json({ id: 'np1' }, 201) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Products' }))
    await user.click(await screen.findByRole('button', { name: 'Table' }))   // the management buttons are in the table view; the gallery is the default
    expect(await screen.findByText('1,500 IQD')).toBeInTheDocument()

    // A new product: names are trimmed only when saved
    await user.click(screen.getByRole('button', { name: 'New product' }))
    expect(screen.getByRole('button', { name: 'Save product' })).toBeDisabled()
    // The unit is chosen from a list, and the names in other languages are not asked for any more
    expect(within(screen.getByLabelText('Unit')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Unit', 'Box', 'Strip', 'Bottle', 'Vial', 'Ampoule', 'Tube', 'Sachet', 'Pack', 'Carton', 'Piece'])
    for (const label of ["Name (Kurdish)", "Name (Arabic)", "Name (English)"]) expect(screen.queryByLabelText(label)).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Code'), 'AMX-250')
    await user.type(screen.getByLabelText('Name'), ' Amoxicillin 250 ')
    await user.selectOptions(screen.getByLabelText('Unit'), 'box')
    await user.selectOptions(screen.getByLabelText('Currency'), 'USD')
    await user.type(screen.getByLabelText('Base price'), '3.5')
    await user.click(screen.getByRole('button', { name: 'Save product' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/products', body: { code: 'AMX-250', name: 'Amoxicillin 250', nameCkb: null, nameAr: null, nameEn: null, unit: 'box', currency: 'USD', basePrice: 3.5, status: 'active' } })

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save product' })).not.toBeInTheDocument())   // the first form is closed
    // A new product with a photo and details: they are saved right after it is created (the server answers with its id)
    await user.click(screen.getByRole('button', { name: 'New product' }))
    await user.type(screen.getByLabelText('Code'), 'IBU-400')
    await user.type(screen.getByLabelText('Name'), 'Ibuprofen 400')
    await user.selectOptions(screen.getByLabelText('Unit'), 'box')
    await user.type(screen.getByLabelText('Base price'), '2')
    await user.type(screen.getByLabelText('Scientific name'), ' Ibuprofen ')
    await user.type(screen.getByLabelText('Barcode'), '6260152300017{Enter}')   // a scanner ends with Enter: the form must wait for the rest
    await user.upload(screen.getByLabelText(/^Photo/, { selector: 'input' }), new File(['x'], 'p.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Save product' }))
    await waitFor(() => expect(JSON.stringify(calls.filter((c) => c.method !== 'GET').map((c) => c.method + ' ' + c.path))).toContain('PUT /products/np1/photo'))
    expect(calls.find((c) => c.path === '/products/np1/details')?.body).toMatchObject({ scientificName: 'Ibuprofen', barcode: '6260152300017', available: true })

    // City prices of a product: end one, add one for a city (no start day = today on the server)
    await user.click(screen.getByRole('button', { name: 'City prices of PAR-500' }))
    expect(await screen.findByText('Erbil', { selector: 'td' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'End price for Erbil' }))
    await answerAsk(['2026-12-31'])
    await user.selectOptions(await screen.findByLabelText('City', { selector: 'select' }), 'p1')
    await user.type(screen.getByLabelText('Price'), '1750')
    await user.click(screen.getByRole('button', { name: 'Add rule' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(6))
    expect(posts(calls).slice(4)).toEqual([
      { method: 'POST', path: '/city-prices/cp1/end', body: { validTo: '2026-12-31' } },
      { method: 'POST', path: '/products/pr1/city-prices', body: { cityId: 'p1', price: 1750, validFrom: null, validTo: null } },
    ])

    // What a customer pays that day comes from the server, with the discounts
    await user.selectOptions(screen.getByLabelText('Customer', { selector: 'select' }), 'c1')
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-10-06' } })
    expect(await screen.findByText('1,620 IQD / Box')).toBeInTheDocument()
    expect(screen.getByText('1,800 IQD (city price)')).toBeInTheDocument()
    expect(await screen.findByText('Several discounts', { exact: false })).toBeInTheDocument()

    // Discounts: an amount needs a product; add one for all products as a percentage; end one
    expect(screen.getByLabelText('Kind')).toBeDisabled()
    await user.type(screen.getByLabelText('Value'), '5')
    await user.click(screen.getByRole('button', { name: 'Add discount' }))
    await user.click(await screen.findByRole('button', { name: 'End discount -10%' }))
    await answerAsk(['2026-12-31'])
    await waitFor(() => expect(posts(calls)).toHaveLength(8))
    expect(posts(calls).slice(6)).toEqual([
      { method: 'POST', path: '/customers/c1/discounts', body: { productId: null, kind: 'percent', value: 5, validFrom: null, validTo: null } },
      { method: 'POST', path: '/discounts/d1/end', body: { validTo: '2026-12-31' } },
    ])
  })

  it('shows a reader the products without any change buttons', async () => {
    const reader: Me = { id: 'r', email: 'rep@t1', roles: ['SalesRep'], permissions: ['catalog.read'] }
    const { api } = server(reader, { '/products?': [{ id: 'pr1', code: 'PAR-500', name: 'Paracetamol 500', nameCkb: null, nameAr: null, nameEn: null, unit: 'box', currency: 'IQD', basePrice: 1500, status: 'active' }], '/products/pr1/city-prices': [] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Products' }))
    await user.click(await screen.findByRole('button', { name: 'Table' }))   // the management buttons are in the table view; the gallery is the default
    await screen.findByText('PAR-500')
    expect(screen.queryByRole('button', { name: 'New product' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit PAR-500' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'City prices of PAR-500' }))
    expect(await screen.findByText('No city prices: every city pays the general price.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add rule' })).not.toBeInTheDocument()
  })

  it('lists orders, shows one with its lines and cancels it, and the order form shows server prices and blocks mixed currencies', async () => {
    const rep2: Me = { id: 'u1', email: 'rep@t1', roles: ['SalesRep'], permissions: ['orders.read', 'orders.create', 'customers.read', 'catalog.read'] }
    const order = {
      id: 'o1', number: 'O-000001', customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', visitId: null, warehouseId: 'w1', warehouseName: 'Erbil warehouse', createdBy: 'u1',
      createdByEmail: 'rep@t1', status: 'placed', currency: 'IQD', total: 4860, note: 'Leave at the door', cancelReason: null, createdAt: '2026-10-06T08:00:00Z',
      items: [{ lineNo: 1, productId: 'pr1', productCode: 'PAR-500', productName: 'Paracetamol 500', unit: 'box', quantity: 3, listPrice: 1800, unitPrice: 1620, lineTotal: 4860, discounts: [{ id: 'd1', kind: 'percent', value: 10 }] }],
    }
    const price = (id: string, code: string, currency: string, amount: number) => ({ productId: id, code, name: `Name ${code}`, unit: 'box', currency, listPrice: amount, listSource: 'base', discounts: [], price: amount })
    const { api, calls } = server(rep2, {
      '/orders?limit=50': [{ ...order, items: [] }],
      '/orders/o1': order,
      '/warehouses/for-order': [{ id: 'w1', code: 'W1', name: 'Erbil warehouse', status: 'active' }],
      '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }],
      [`/customers/c1/prices?date=${iraqToday()}`]: [price('pr1', 'PAR-500', 'IQD', 1620), price('pr2', 'AMX-250', 'USD', 4), { ...price('pr3', 'OLD-1', 'IQD', 5), available: false }],
    }, { '/orders': json({ id: 'o2', number: 'O-000002', currency: 'IQD', total: 3240, replayed: false }, 201) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Orders' }))
    expect(await screen.findByText('O-000001')).toBeInTheDocument()
    expect(screen.getByText('4,860 IQD')).toBeInTheDocument()

    // One order: lines with the discounts the server applied; the creator may cancel it with a reason
    await user.click(screen.getByRole('button', { name: 'Details of O-000001' }))
    expect(await screen.findByText('-10%')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel order' }))
    await answerAsk([' Customer changed his mind '])
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/orders/o1/cancel', body: { reason: 'Customer changed his mind' } })

    // A new order: prices are the server's, a second currency blocks the order, the order carries no price at all
    await user.click(screen.getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('button', { name: 'New order' }))
    await screen.findByRole('option', { name: 'P-1 · Shifa' })
    await user.selectOptions(screen.getByLabelText('Customer', { selector: 'select' }), 'c1')
    await user.selectOptions(screen.getByLabelText('Warehouse', { selector: 'select' }), 'w1')
    const productBox = await screen.findByLabelText('Product', { selector: 'select' })
    expect(within(productBox).queryByRole('option', { name: /OLD-1/ })).not.toBeInTheDocument()   // temporarily unavailable: not orderable
    await user.selectOptions(productBox, 'pr1')
    await user.type(screen.getByLabelText('Quantity'), '2')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    expect(await screen.findByText('Total: 3,240 IQD')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Product', { selector: 'select' }), 'pr2')
    await user.type(screen.getByLabelText('Quantity'), '1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    expect(screen.getByText('All lines of one order must use the same currency.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Place order' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Remove AMX-250' }))
    await user.type(screen.getByLabelText('Note'), ' at noon ')
    await user.click(screen.getByRole('button', { name: 'Place order' }))
    expect(await screen.findByText('Order O-000002 placed: 3,240 IQD')).toBeInTheDocument()
    const sent = posts(calls)[1]!
    expect(sent.path).toBe('/orders')
    expect(sent.body).toMatchObject({ customerId: 'c1', warehouseId: 'w1', note: 'at noon', items: [{ productId: 'pr1', quantity: 2 }] })
    expect(JSON.stringify(sent.body)).not.toMatch(/price/i)
    expect((sent.body as { clientRef: string }).clientRef).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('visits: a manager opens the specialised form of a visit in progress, and a visit without a form says so', async () => {
    const sm: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['visits.write', 'visits.cancel', 'customers.read'] }
    const { api } = server(sm, {
      [`/visit-plan?scheduleDate=${iraqToday()}`]: [visit('v1', 'InVisit'), { ...visit('v2', 'Completed'), customerCode: 'P-9', customerName: 'Noor' }, visit('v3', 'Planned')],
      '/visits/v1/report/details': { visitId: 'v1', visitType: 'pharmacy', purpose: 'order_follow_up', personMet: 'Dr. Karwan', personRole: null, needs: 'more stock', products: [{ id: 'p1', code: 'PAR-500', name: 'Paracetamol' }],
        specialty: null, dailyPatients: null, monthlySales: 1500000, competitors: 'Pharma X', monthlyVolume: null, paymentTerms: null, currency: 'IQD', updatedAt: '2026-10-07T08:00:00Z' },
      '/users': [],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Visits' }))
    await user.click(await screen.findByRole('button', { name: 'Visit form of P-1' }))
    expect(await screen.findByText('Order follow-up', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(/PAR-500 · Paracetamol/)).toBeInTheDocument()
    expect(screen.getByText(/Pharma X/)).toBeInTheDocument()
    expect(screen.getByText(/1500000 IQD/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Visit form of P-9' }))
    expect(await screen.findByText('No visit form was filled.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Visit form of/ })).toHaveLength(2)   // the planned visit has none
  })

  it('reports: the totals show numerator over denominator, nothing to measure is a dash, the filters go to the server and the table downloads as CSV', async () => {
    const mgr: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['reports.read'] }
    const counts = { visitsPlanned: 6, visitsCompleted: 3, visitsFailed: 1, delayBase: 3, delayedVisits: 2, newCustomers: 2, approvedNewCustomers: 1, orders: 3, ordersDelivered: 1, ordersDeliveryFailed: 1,
      orderTotals: [{ currency: 'IQD', total: 3000 }, { currency: 'USD', total: 5 }], followUpBase: 0, followUpsOverdue: 0 }
    const rates = { visitCompletion: 50, visitFailure: 16.7, delay: 66.7, orderDelivery: 50, followUpOverdue: null }
    const row = { userId: 'u1', email: 'rep@t1', teamName: 'Team A', counts, rates }
    const report = { from: '2026-10-01', to: '2026-10-05', total: { ...row, userId: '00000000-0000-0000-0000-000000000000', email: null, teamName: null }, users: [row],
      alerts: [{ kind: 'gps_mocked', category: 'security', total: 1, handled: 1, valid: 0, suspicious: 0, fraud: 1 }] }
    const { api } = server(mgr, {}, {})
    const original = api.request.bind(api)
    const asked: string[] = []
    api.request = async (path: string, init?: RequestInit) => (path.startsWith('/reports/kpis') ? (asked.push(path), json(report)) : path === '/regions' ? json([{ id: 'r1', name: 'Erbil' }]) : path === '/teams' ? json([{ id: 't1', name: 'Team A', regionId: 'r1' }]) : original(path, init))
    const saved: { name: string; text: string }[] = []
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { void (blob as Blob).text().then((text) => saved.push({ name: 'file', text })); return 'blob:x' })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Reports' }))
    expect(await screen.findByText('3 of 6')).toBeInTheDocument()                  // completed of planned
    expect(screen.getAllByText('50%').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/3,000 IQD · 5 USD/).length).toBeGreaterThan(0)    // money stays per currency
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)                    // overdue follow-ups: nothing to measure
    expect(screen.getByText('rep@t1').closest('td')).toHaveTextContent('Team A')
    expect(screen.getByText('Fake GPS position')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Customer type'), 'Doctor')
    await waitFor(() => expect(asked.some((p) => p.includes('customerType=Doctor'))).toBe(true))
    await user.selectOptions(screen.getByLabelText('Region'), 'r1')
    await waitFor(() => expect(asked.some((p) => p.includes('regionId=r1') && p.includes('customerType=Doctor'))).toBe(true))

    await user.click(screen.getByRole('button', { name: 'Download CSV' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    expect(saved[0]!.text).toContain('rep@t1,Team A,6,3,1,50,16.7,3,2,66.7')
    createUrl.mockRestore()
  })

  it('anti-fraud: a security alert shows its evidence and cannot be handled without the result of the review', async () => {
    const boss: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['alerts.read', 'alerts.security.read', 'alerts.handle'] }
    const alert = { id: 'a1', kind: 'impossible_speed', category: 'security', severity: 'warning', subjectEmail: 'rep@t1', customerCode: null, customerName: null, detail: '600 km/h', status: 'seen',
      occurredAt: '2026-10-05T03:20:00Z', handledByEmail: null, handledNote: null, evidence: '{"distanceM":100000,"seconds":600,"speedKmh":600,"at":"2026-10-05T03:20:00Z"}', handledOutcome: null }
    const { api, calls } = server(boss, { '/alerts/count': { new: 0 }, '/alerts?limit=200': [alert] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Alerts' }))
    expect(await screen.findByText(/Impossible speed between two points/)).toBeInTheDocument()
    expect(screen.getByText(/speedKmh: 600/)).toBeInTheDocument()
    expect(screen.getByText(/at: .*05\/10\/2026, 06:20/)).toBeInTheDocument()   // the time of the evidence, in Iraq time
    const handle = screen.getByRole('button', { name: 'Handle Impossible speed between two points' })
    expect(handle).toBeDisabled()                          // the result of the review is needed first
    await user.selectOptions(screen.getByLabelText('Result of the review of Impossible speed between two points'), 'valid')
    await user.click(handle)
    await answerAsk([' phone was in a car '])
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/alerts/a1/handle', body: { note: 'phone was in a car', outcome: 'valid' } })
  })

  it('alerts: the shift settings open in a window, and the page says that they were saved when it closes', async () => {
    const boss: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['alerts.read', 'alerts.handle'] }
    const { api, calls } = server(boss, { '/alerts/count': { new: 0 }, '/alerts?limit=200': [], '/settings/shift-alerts': { shiftWindowHours: 4, stationaryMinutes: 30 } })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Alerts' }))
    await user.click(await screen.findByRole('button', { name: 'Shift alerts' }))
    const form = within(screen.getByRole('dialog', { name: 'Shift alerts' }))
    await user.clear(form.getByLabelText('Alert after minutes in one place'))
    await user.type(form.getByLabelText('Alert after minutes in one place'), '45')
    await user.click(form.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Saved.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/settings/shift-alerts', body: { shiftWindowHours: 4, stationaryMinutes: 45 } })
  })

  it('alerts: the tab shows the number of new alerts; a manager marks one seen, handles it with a note and checks now', async () => {
    const sup: Me = { id: 's', email: 'sup@t1', roles: ['Supervisor'], permissions: ['alerts.read', 'alerts.handle'] }
    const base = { severity: 'warning', subjectEmail: 'rep@t1', customerCode: 'P-1', customerName: 'Shifa', detail: null, occurredAt: '2026-10-05T06:00:00Z', handledByEmail: null, handledNote: null }
    const { api, calls } = server(sup, {
      '/alerts/count': { new: 2 },
      '/alerts?limit=200': [
        { ...base, id: 'a1', kind: 'followup_overdue', category: 'operational', status: 'new' },
        { ...base, id: 'a2', kind: 'visit_long_stay', category: 'operational', status: 'seen', detail: 'report_missing' },
        { ...base, id: 'a3', kind: 'gps_mocked', category: 'security', status: 'handled', handledNote: 'phone replaced' },
      ],
      '/alerts?limit=200&category=security': [{ ...base, id: 'a3', kind: 'gps_mocked', category: 'security', status: 'handled', handledNote: 'phone replaced' }],
    }, { '/alerts/scan': json({ created: 3 }) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Alerts (2)' }))
    expect(await screen.findByText('Follow-up overdue')).toBeInTheDocument()
    expect(screen.getByText(/Long stay in a visit \(report missing\)/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Handle Fake GPS position' })).not.toBeInTheDocument()   // a handled alert has no buttons

    await user.click(screen.getByRole('button', { name: 'Mark Follow-up overdue seen' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/alerts/a1/seen', body: undefined })
    await user.click(screen.getByRole('button', { name: 'Handle Follow-up overdue' }))
    await answerAsk([' called the pharmacy '])
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)[1]).toEqual({ method: 'POST', path: '/alerts/a1/handle', body: { note: 'called the pharmacy', outcome: null } })

    await user.click(screen.getByRole('button', { name: 'Check now' }))
    expect(await screen.findByText('3 new alerts')).toBeInTheDocument()
    expect(posts(calls)[2]!.path).toBe('/alerts/scan')

    await user.selectOptions(screen.getByLabelText('Category'), 'security')
    expect(await screen.findByText(/phone replaced/)).toBeInTheDocument()
    expect(screen.queryByText('Follow-up overdue')).not.toBeInTheDocument()
  })

  it('samples: a manager with samples.record records one from the panel; a reader without it sees no form', async () => {
    const sm: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['samples.read', 'samples.record', 'customers.read', 'catalog.read'] }
    const product = { id: 'p1', code: 'MED-1', name: 'Painkiller', nameCkb: null, nameAr: null, nameEn: null, unit: 'box', currency: 'IQD', basePrice: 1000, status: 'active' }
    const { api, calls } = server(sm, { '/samples?limit=50': [], '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }], '/products?': [product] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Samples' }))
    await user.click(await screen.findByRole('button', { name: 'Record sample' }))
    const form = screen.getByRole('dialog', { name: 'Record sample' })
    await screen.findByRole('option', { name: 'P-1 · Shifa' })
    await user.selectOptions(await screen.findByLabelText('Customer', { selector: 'select' }), 'c1')
    await user.selectOptions(await screen.findByLabelText('Product', { selector: 'select' }), 'p1')
    await user.type(screen.getByLabelText('Quantity'), '2')
    await user.type(screen.getByLabelText('Recipient'), ' Dr. Ali ')
    await user.click(within(form).getByRole('button', { name: 'Record sample' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Sample recorded.')
    const sent = posts(calls)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/samples', body: { customerId: 'c1', productId: 'p1', quantity: 2, recipientName: 'Dr. Ali', batchNumber: null, expiryDate: null, note: null } })
  })

  it('samples: no form without samples.record', async () => {
    const reader: Me = { id: 'r', email: 'r@t1', roles: ['CompanyManager'], permissions: ['samples.read'] }
    const { api } = server(reader, { '/samples?limit=50': [] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Samples' }))
    expect(await screen.findByText('No samples.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record sample' })).not.toBeInTheDocument()
  })

  it('follow-ups: the creator edits subject and due day of an open one; a completed one has no Edit', async () => {
    const rep1: Me = { id: 'u1', email: 'rep@t1', roles: ['SalesRep'], permissions: ['followups.create', 'customers.read'] }
    const base = { customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', assigneeId: 'u1', assigneeEmail: 'rep@t1', createdBy: 'u1', createdByEmail: 'rep@t1', resultNote: null, cancelReason: null, createdAt: '2026-10-01T08:00:00Z', completedAt: null }
    const { api, calls } = server(rep1, {
      '/followups?limit=200': [{ ...base, id: 'f1', subject: 'Call back', dueDate: '2099-01-01', status: 'pending', isOverdue: false }, { ...base, id: 'f2', subject: 'Done thing', dueDate: '2026-10-02', status: 'completed', isOverdue: false, resultNote: 'ok' }],
      '/customers?limit=100': [],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Follow-ups' }))
    expect(await screen.findByText('Call back')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Done thing' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit Call back' }))
    const subject = screen.getAllByLabelText('Subject', { selector: 'input' }).at(-1) as HTMLElement
    await user.clear(subject)
    await user.type(subject, 'Call back Monday')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'PUT', path: '/followups/f1', body: { subject: 'Call back Monday', dueDate: '2099-01-01' } })
  })

  it('follow-ups: a manager sees overdue ones, makes one for a rep, reassigns and cancels with a reason', async () => {
    const sm: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['followups.read', 'followups.create', 'followups.manage', 'customers.read', 'user.manageroles'] }
    const base = { customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', assigneeId: 'u1', assigneeEmail: 'rep@t1', createdBy: 'u1', createdByEmail: 'rep@t1', resultNote: null, cancelReason: null, createdAt: '2026-10-01T08:00:00Z', completedAt: null }
    const { api, calls } = server(sm, {
      '/followups?limit=200': [{ ...base, id: 'f1', subject: 'Old promise', dueDate: '2026-10-01', status: 'pending', isOverdue: true }, { ...base, id: 'f2', subject: 'Done thing', dueDate: '2026-10-02', status: 'completed', isOverdue: false, resultNote: 'got it' }],
      '/followups?limit=200&overdue=true': [{ ...base, id: 'f1', subject: 'Old promise', dueDate: '2026-10-01', status: 'pending', isOverdue: true }],
      '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }],
      '/users': [rep, { ...rep, id: 'u2', email: 'rep2@t1' }],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Follow-ups' }))
    expect(await screen.findByText('Old promise')).toBeInTheDocument()
    expect(screen.getByText(/got it/)).toBeInTheDocument()
    expect(screen.getAllByText(/Overdue/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Cancel Done thing' })).not.toBeInTheDocument()   // a completed one cannot be cancelled

    // Cancel with a reason, reassign to another user
    await user.click(screen.getByRole('button', { name: 'Cancel Old promise' }))
    await answerAsk([' customer closed '])
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/followups/f1/cancel', body: { reason: 'customer closed' } })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()   // the forms open in a pop-up, only when asked for
    await user.click(screen.getByRole('button', { name: 'Edit Old promise' }))
    await user.selectOptions(screen.getByLabelText('Responsible', { selector: 'select' }), 'u2')
    await user.click(screen.getByRole('button', { name: 'Reassign' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)[1]).toEqual({ method: 'POST', path: '/followups/f1/reassign', body: { assigneeId: 'u2' } })

    // A new one for a rep: the due day is not before today, the reference is stable per form
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'New follow-up' }))
    await user.selectOptions(await screen.findByLabelText('Customer', { selector: 'select' }), 'c1')
    await user.type(screen.getByLabelText('Subject', { selector: 'input' }), ' Call back ')
    await user.selectOptions(screen.getByLabelText('Responsible user', { selector: 'select' }), 'u2')
    await user.click(screen.getByRole('button', { name: 'Save follow-up' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(3))
    const sent = posts(calls)[2]!
    expect(sent.path).toBe('/followups')
    expect(sent.body).toMatchObject({ customerId: 'c1', subject: 'Call back', dueDate: iraqToday(), assigneeId: 'u2' })
    expect((sent.body as { clientRef: string }).clientRef).toMatch(/^[0-9a-f-]{36}$/)

    // The overdue filter asks the server
    await user.click(screen.getByLabelText('Overdue only'))
    await waitFor(() => expect(calls.some((c) => c.path === '/followups?limit=200&overdue=true')).toBe(true))
  })

  it('samples: a manager reads the list and voids a record with a reason; a rep sees the tab without the void button', async () => {
    const sample = { id: 's1', number: 'S-000001', customerCode: 'P-1', customerName: 'Shifa', productCode: 'PAR-500', productName: 'Paracetamol 500', unit: 'box', quantity: 3, recipientName: 'Dr. Karwan',
      batchNumber: 'B-17', expiryDate: '2027-03-31', note: null, distributedByEmail: 'sci@t1', status: 'given', voidReason: null, createdAt: '2026-10-07T08:00:00Z' }
    const sm: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['samples.read', 'samples.manage'] }
    const { api, calls } = server(sm, { '/samples?limit=50': [sample] })
    const user = userEvent.setup()
    const view = render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Samples' }))
    expect(await screen.findByText('S-000001')).toBeInTheDocument()
    expect(screen.getByText('B-17')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Void S-000001' }))
    await answerAsk([' typed twice '])
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/samples/s1/void', body: { reason: 'typed twice' } })
    view.unmount()

    const sci: Me = { id: 'u1', email: 'sci@t1', roles: ['ScientificRep'], permissions: ['samples.record'] }
    const second = server(sci, { '/samples?limit=50': [sample] })
    render(<App api={second.api} />)
    await user.click(await screen.findByRole('button', { name: 'Samples' }))
    expect(await screen.findByText('S-000001')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Void S-000001' })).not.toBeInTheDocument()
  })

  it('payments: the finance manager confirms a visitor\'s payment, corrects and voids it, and a record needs the reference for FIB', async () => {
    const finance: Me = { id: 'f', email: 'fin@t1', roles: ['FinanceManager'], permissions: ['payments.read', 'payments.record', 'payments.manage', 'customers.read', 'orders.read'] }
    const pay = { id: 'p1', number: 'P-000001', customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', orderId: null, orderNumber: null, method: 'cash', currency: 'IQD', amount: 5000, reference: null, note: null,
      status: 'collected', receivedByEmail: 'rep@t1', confirmedByEmail: null, closedReason: null, createdAt: '2026-10-07T08:00:00Z' }
    const { api, calls } = server(finance, {
      '/payments?limit=50': [pay],
      '/payments/p1': { ...pay, history: [{ status: 'collected', actorEmail: 'rep@t1', note: null, at: '2026-10-07T08:00:00Z' }] },
      '/customers/c1/balance': { customerId: 'c1', items: [{ currency: 'IQD', delivered: 14000, confirmed: 0, collected: 5000, balance: 14000 }] },
      '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }],
      '/orders?limit=50': [],
    }, { '/payments': json({ id: 'p2', number: 'P-000002', status: 'confirmed', replayed: false }, 201) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Payments' }))
    expect(await screen.findByText('P-000001')).toBeInTheDocument()
    expect(screen.getByText('5,000 IQD')).toBeInTheDocument()

    // Details: history and the customer's balance; confirm, then correct with a reason and the right amount
    await user.click(screen.getByRole('button', { name: 'Details of P-000001' }))
    expect(await screen.findByText(/Still owed 14,000/)).toBeInTheDocument()
    expect(screen.getByText(/07\/10\/2026, 11:00\u2069 · Collected, waiting for finance/)).toBeInTheDocument()   // Iraq time; the server sends 08:00 UTC
    await user.click(screen.getByRole('button', { name: 'Confirm received' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/payments/p1/confirm', body: undefined })
    await user.click(await screen.findByRole('button', { name: 'Correct' }))
    await answerAsk(['4500', ' counted again '])
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)[1]).toEqual({ method: 'POST', path: '/payments/p1/correct', body: { orderId: null, method: 'cash', currency: 'IQD', amount: 4500, reference: null, note: null, reason: 'counted again' } })
    await user.click(screen.getByRole('button', { name: 'Void' }))
    await answerAsk(['typed twice'])
    await waitFor(() => expect(posts(calls)).toHaveLength(3))
    expect(posts(calls)[2]).toEqual({ method: 'POST', path: '/payments/p1/void', body: { reason: 'typed twice' } })

    // A new payment: FIB needs the transaction number
    await user.click(screen.getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('button', { name: 'Record payment' }))
    await screen.findByRole('option', { name: 'P-1 · Shifa' })
    await user.selectOptions(screen.getByLabelText('Customer', { selector: 'select' }), 'c1')
    await user.selectOptions(screen.getByLabelText('Method'), 'fib')
    await user.type(screen.getByLabelText('Amount'), '2500')
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled()
    await user.type(screen.getByLabelText('Reference (transaction number)'), ' TX-9 ')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    expect(await screen.findByText('Payment P-000002 saved')).toBeInTheDocument()
    const sent = posts(calls)[3]!
    expect(sent.path).toBe('/payments')
    expect(sent.body).toMatchObject({ customerId: 'c1', orderId: null, method: 'fib', currency: 'IQD', amount: 2500, reference: 'TX-9', note: null })
    expect((sent.body as { clientRef: string }).clientRef).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('payments: a visitor sees the tab and the form but no confirm, void or correct buttons', async () => {
    const visitor: Me = { id: 'u1', email: 'rep@t1', roles: ['SalesRep'], permissions: ['payments.record', 'customers.read'] }
    const pay = { id: 'p1', number: 'P-000001', customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', orderId: null, orderNumber: null, method: 'cash', currency: 'IQD', amount: 5000, reference: null, note: null,
      status: 'collected', receivedByEmail: 'rep@t1', confirmedByEmail: null, closedReason: null, createdAt: '2026-10-07T08:00:00Z' }
    const { api } = server(visitor, { '/payments?limit=50': [pay], '/payments/p1': { ...pay, history: [] }, '/customers/c1/balance': { customerId: 'c1', items: [] }, '/customers?limit=100': [] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Payments' }))
    await user.click(await screen.findByRole('button', { name: 'Details of P-000001' }))
    const details = await screen.findByRole('dialog', { name: 'Details of P-000001' })
    expect(await within(details).findByText('Collected, waiting for finance')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirm received' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Void' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Correct' })).not.toBeInTheDocument()
    await user.click(within(details).getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled()
  })

  it('lets the sales manager add and switch off warehouses', async () => {
    const seller: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['orders.read', 'orders.create', 'warehouses.manage', 'orders.cancel', 'customers.read'] }
    const { api, calls } = server(seller, { '/orders?limit=50': [], '/warehouses': [], '/warehouses/for-order': [], '/warehouses?includeInactive=true': [{ id: 'w1', code: 'W1', name: 'Erbil warehouse', status: 'active' }], '/customers?limit=100': [] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Warehouses' }))
    expect(await screen.findByText('Erbil warehouse')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Deactivate' }))
    await user.click(screen.getByRole('button', { name: 'Add warehouse' }))
    await user.type(screen.getByLabelText('Code', { selector: 'input' }), 'W2')
    await user.type(screen.getByLabelText('Name', { selector: 'input' }), ' Basra warehouse ')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add warehouse' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/warehouses/w1', body: { name: 'Erbil warehouse', status: 'inactive' } },
      { method: 'POST', path: '/warehouses', body: { code: 'W2', name: 'Basra warehouse' } },
    ])
  })

  it('warehouse work: start preparing, report less with a reason, hand over to a driver', async () => {
    const worker: Me = { id: 'w1', email: 'wh@t1', roles: ['WarehouseManager'], permissions: ['warehouse.work'] }
    const line = (lineNo: number, code: string, quantity: number): Record<string, unknown> => ({ lineNo, productId: `p${lineNo}`, productCode: code, productName: `Name ${code}`, unit: 'box', quantity, listPrice: 1000, unitPrice: 1000, lineTotal: 1000 * quantity, discounts: [] })
    const base = { id: 'o1', number: 'O-000001', customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', visitId: null, warehouseId: 'w1', warehouseName: 'Erbil warehouse', createdBy: 'u1', createdByEmail: 'rep@t1', currency: 'IQD', total: 14000, note: null, cancelReason: null, createdAt: '2026-10-06T08:00:00Z', items: [line(1, 'PAR-500', 10), line(2, 'AMX-250', 4)], history: [{ status: 'placed', actorEmail: 'rep@t1', note: null, at: '2026-10-06T21:30:00Z' }] }
    let current: Record<string, unknown> = { ...base, status: 'placed' }
    const { api, calls } = server(worker, { '/warehouse/orders?limit=50': [{ ...base, status: 'placed', items: [] }], '/warehouse/drivers': [{ id: 'd1', email: 'driver@t1' }] })
    // The detail follows the status the fake server is in
    const original = api.request.bind(api)
    api.request = async (path: string, init?: RequestInit) => (path === '/warehouse/orders/o1' ? json(current) : original(path, init))
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Warehouse' }))
    await user.click(await screen.findByRole('button', { name: 'Details of O-000001' }))
    expect(await screen.findByText(/07\/10\/2026, 00:30\u2069 · placed · rep@t1/)).toBeInTheDocument()   // after midnight in Iraq, still 6 October in UTC
    await user.click(await screen.findByRole('button', { name: 'Start preparing' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/warehouse/orders/o1/start', body: undefined })

    // Preparing: less than ordered needs a reason before "ready" works
    current = { ...base, status: 'preparing' }
    await user.click(screen.getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('button', { name: 'Details of O-000001' }))
    await user.type(await screen.findByLabelText('Prepared quantity of AMX-250'), '3')
    expect(screen.getByRole('button', { name: 'Mark ready' })).toBeDisabled()
    expect(screen.getByText('Less than ordered: write the reason.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Reason for AMX-250'), ' only 3 in stock ')
    await user.click(screen.getByRole('button', { name: 'Mark ready' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)[1]).toEqual({ method: 'POST', path: '/warehouse/orders/o1/ready', body: { lines: [{ lineNo: 1, quantity: 10, reason: null }, { lineNo: 2, quantity: 3, reason: 'only 3 in stock' }] } })

    // Ready: choose the driver and hand over
    current = { ...base, status: 'ready', items: [{ ...line(1, 'PAR-500', 10), preparedQuantity: 10 }, { ...line(2, 'AMX-250', 4), preparedQuantity: 3, shortageReason: 'only 3 in stock' }] }
    await user.click(screen.getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('button', { name: 'Details of O-000001' }))
    expect(await screen.findByText('3 (only 3 in stock)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hand over to driver' })).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Driver'), 'd1')
    await user.click(screen.getByRole('button', { name: 'Hand over to driver' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(3))
    expect(posts(calls)[2]).toEqual({ method: 'POST', path: '/warehouse/orders/o1/handover', body: { driverId: 'd1' } })
  })

  it('wholesaler officer: sees the open orders of the wholesalers and marks one as sent', async () => {
    const officer: Me = { id: 'o', email: 'officer@t1', roles: ['WholesalerOfficer'], permissions: ['wholesaler.work'] }
    const order = { id: 'o1', number: 'O-000001', createdAt: '2026-10-26T09:00:00Z', status: 'placed', warehouseId: 'w1', wholesalerName: 'Al-Noor', customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', contactName: null, phone: '0750', phone2: null, address: 'Ankawa', place: 'Erbil', currency: 'IQD', total: 15000, note: null, lines: [{ productCode: 'PAR-500', productName: 'Paracetamol', unit: 'box', quantity: 10, unitPrice: 1500, lineTotal: 15000 }] }
    const { api, calls } = server(officer, {
      '/wholesaler/warehouses': [{ id: 'w1', code: 'W1', name: 'Al-Noor', openOrders: 1 }],
      '/wholesaler/orders?limit=200': [order],
      '/wholesaler/orders?limit=200&warehouseId=w1': [order],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Wholesaler orders' }))
    expect(await screen.findByText('Paracetamol')).toBeInTheDocument()
    expect(screen.getByText('0750')).toBeInTheDocument()
    expect(screen.getByText('Ankawa', { exact: false })).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Choose the wholesaler'), 'w1')
    await waitFor(() => expect(calls.some((c) => c.path === '/wholesaler/orders?limit=200&warehouseId=w1')).toBe(true))
    await user.click(await screen.findByRole('button', { name: 'Mark O-000001 as sent' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/wholesaler/orders/o1/dispatch', body: { note: null } })
  })

  it('marketing: creates a campaign from a template and works the queue with WhatsApp links', async () => {
    const rep: Me = { id: 'r', email: 'rep@t1', roles: ['SalesRep'], permissions: ['marketing.use', 'customers.read'] }
    const message = { id: 'm1', customerId: 'c1', customerName: 'Shifa', phone: '0750 111 2233', message: 'Hi Shifa', status: 'queued' }
    const { api, calls } = server(rep, {
      '/marketing/templates': [{ id: 't1', name: 'Offer', body: 'Hi {name}', isActive: true }],
      '/marketing/campaigns': [{ id: 'k1', name: 'Spring', createdAt: '2026-10-26T09:00:00Z', createdByEmail: 'rep@t1', queued: 1, sent: 0, skipped: 0 }],
      '/marketing/campaigns/k1/messages': [message],
    }, { '/marketing/campaigns': json({ id: 'k1', queued: 1, skippedNoPhone: 2 }, 201) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Marketing messages' }))
    await user.click(await screen.findByRole('button', { name: 'New campaign' }))
    await screen.findByRole('option', { name: /^(Offer|Spring)/ })
    await user.type(await screen.findByLabelText('Campaign name'), ' Spring ')
    await user.selectOptions(screen.getByLabelText('Choose a template…'), 't1')
    await user.click(screen.getByLabelText('Pharmacy'))
    await user.click(screen.getByRole('button', { name: 'Create the queue' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(1))
    expect(posts(calls)[0]).toEqual({ method: 'POST', path: '/marketing/campaigns', body: { name: 'Spring', templateId: 't1', customerTypes: ['Pharmacy'], delivery: 'manual' } })
    expect(await screen.findByText('1 messages are in the queue, 2 customers have no usable phone.')).toBeInTheDocument()
    const open = await screen.findByRole('link', { name: 'Open WhatsApp for Shifa' })
    expect(open).toHaveAttribute('href', 'https://wa.me/9647501112233?text=Hi%20Shifa')
    await user.click(screen.getByRole('button', { name: 'Shifa: message sent' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)[1]).toEqual({ method: 'POST', path: '/marketing/messages/m1/sent', body: undefined })
  })

  it('assigns warehouse workers to a warehouse (only workers can be chosen)', async () => {
    const seller: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['orders.read', 'warehouses.manage', 'customers.read', 'user.manageroles'] }
    const wh = (id: string, email: string, roles: string[]): UserSummary => ({ id, email, roles, teamId: null, teamName: null, regionId: null, activeSessions: 0, isActive: true })
    const { api, calls } = server(seller, {
      '/orders?limit=50': [], '/warehouses?includeInactive=true': [{ id: 'w1', code: 'W1', name: 'Erbil warehouse', status: 'active' }], '/customers?limit=100': [],
      '/warehouses/w1/staff': [{ userId: 'u9', email: 'old@t1' }],
      '/users': [wh('u1', 'worker@t1', ['WarehouseManager']), wh('u2', 'rep@t1', ['SalesRep']), wh('u9', 'old@t1', ['WarehouseManager'])],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Warehouses' }))
    await user.click(await screen.findByRole('button', { name: 'Staff of Erbil warehouse' }))
    expect(await screen.findByText('old@t1')).toBeInTheDocument()
    const choose = screen.getByRole('combobox', { name: 'Choose a warehouse worker…' })
    expect(within(choose).queryByRole('option', { name: 'rep@t1' })).not.toBeInTheDocument()   // not a warehouse worker
    expect(within(choose).queryByRole('option', { name: 'old@t1' })).not.toBeInTheDocument()   // already there
    await user.selectOptions(choose, 'u1')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Remove old@t1' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)).toEqual([
      { method: 'POST', path: '/warehouses/w1/staff', body: { userId: 'u1' } },
      { method: 'DELETE', path: '/warehouses/w1/staff/u9', body: undefined },
    ])
  })

  it('shows what was delivered, who received it and how far the driver was', async () => {
    const reader: Me = { id: 'f', email: 'fin@t1', roles: ['FinanceManager'], permissions: ['orders.read'] }
    const order = {
      id: 'o1', number: 'O-000001', customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', visitId: null, warehouseId: 'w1', warehouseName: 'Erbil warehouse', createdBy: 'u1',
      createdByEmail: 'rep@t1', status: 'delivered', currency: 'IQD', total: 18000, note: null, cancelReason: null, createdAt: '2026-10-06T08:00:00Z', driverId: 'd1', driverEmail: 'driver@t1',
      items: [{ lineNo: 1, productId: 'p1', productCode: 'PAR-500', productName: 'Paracetamol', unit: 'box', quantity: 4, listPrice: 1000, unitPrice: 1000, lineTotal: 4000, discounts: [], preparedQuantity: 3, shortageReason: 'stock', deliveredQuantity: 2, deliveryReason: 'refused one' }],
      history: [{ status: 'placed', actorEmail: 'rep@t1', note: null, at: '2026-10-06T08:00:00Z' }, { status: 'delivered', actorEmail: 'driver@t1', note: null, at: '2026-10-06T12:00:00Z', distanceMeters: 15 }],
      delivery: { receiverName: 'Ali Hassan', deliveryNote: 'at the door', failureReason: null },
    }
    const { api } = server(reader, { '/orders?limit=50': [{ ...order, items: [] }], '/orders/o1': order })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Orders' }))
    await user.click(await screen.findByRole('button', { name: 'Details of O-000001' }))
    expect(await screen.findByText('2 (refused one)')).toBeInTheDocument()       // delivered
    expect(screen.getByText('3 (stock)')).toBeInTheDocument()                    // prepared
    expect(screen.getByText('Ali Hassan · at the door')).toBeInTheDocument()
    expect(screen.getByText(/06\/10\/2026, 15:00\u2069 · delivered · driver@t1 · 15 m from the customer/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument()   // delivered: nothing to cancel
  })

  it('edits the visit hours of a customer and rejects hours that overlap', async () => {
    const editor: Me = { id: 'm', email: 'rep@t1', roles: ['SalesRep'], permissions: ['customers.read', 'customers.write'] }
    const hours = [{ weekday: 2, opensAt: '09:00:00', closesAt: '13:00:00' }]
    const { api, calls } = server(editor, { '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }], '/customers/c1/visit-windows': hours })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: /^Quick view/ }))
    await user.click(await screen.findByRole('button', { name: 'Visit hours' }))
    expect(await screen.findByLabelText('From')).toHaveValue('09:00')

    // A second window on the same day that overlaps the first is refused before anything is sent
    await user.click(screen.getByRole('button', { name: 'Add hours' }))
    const days = screen.getAllByLabelText('Day')
    await user.selectOptions(days[1]!, '2')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('must not overlap')
    expect(posts(calls)).toEqual([])

    // Thursday afternoon instead
    await user.selectOptions(days[1]!, '4')
    fireEvent.change(screen.getAllByLabelText('From')[1]!, { target: { value: '15:00' } })
    fireEvent.change(screen.getAllByLabelText('To')[1]!, { target: { value: '18:30' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(posts(calls)).toEqual([
      { method: 'PUT', path: '/customers/c1/visit-windows', body: { windows: [hours[0], { weekday: 4, opensAt: '15:00:00', closesAt: '18:30:00' }] } },
    ])
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument()   // the editor closes after saving
  })

  it('shows the visit hours read-only without customers.write', async () => {
    const reader: Me = { id: 'f', email: 'finance@t1', roles: ['FinanceManager'], permissions: ['customers.read'] }
    const { api } = server(reader, { '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }], '/customers/c1/visit-windows': [{ weekday: 0, opensAt: '08:00:00', closesAt: '12:00:00' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: /^Quick view/ }))
    await user.click(await screen.findByRole('button', { name: 'Visit hours' }))
    expect(await screen.findByLabelText('From')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Add hours' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('browses the places tree and adds, renames, moves, merges and deactivates without approval', async () => {
    const manager2: Me = { id: 'm', email: 'm@t1', roles: ['SalesManager'], permissions: ['customers.read', 'places.manage'] }
    const none = { nameCkb: null, nameAr: null, nameEn: null }
    const erbil = place('ci', 'city', 'Erbil', null, 'active', null, 2)
    const duhok = place('du', 'city', 'Duhok')
    const ankawa = place('an', 'neighbourhood', 'Ankawa', 'ci', 'active', null, 2)
    const bakhtiari = place('bk', 'neighbourhood', 'Bakhtiari', 'ci')
    const main = place('ms', 'street', 'Main Street', 'an', 'active', null, 1)
    const alley2 = place('a2', 'alley', 'Alley 2', 'an')
    const { api, calls } = server(manager2, {
      '/places?limit=2000&kind=city': [erbil, duhok],
      '/provinces': [{ id: 'pv', name: 'Hawler', nameCkb: null, nameAr: null, nameEn: null, cityCount: 0 }],
      '/places?limit=2000&parentId=ci': [ankawa, bakhtiari],
      '/places?limit=2000&parentId=an': [main, alley2],
      '/places?limit=2000&parentId=an&includeInactive=true': [main, alley2, place('old', 'street', 'Old Street', 'an', 'inactive'), place('gone', 'street', 'Gone Street', 'an', 'inactive', 'ms')],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Places' }))
    await screen.findByRole('button', { name: 'Open Erbil' })

    // A new city can get its province at once (step 5.80); below a city there is no such choice
    const close = () => user.click(screen.getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('button', { name: 'Add a city' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Koya')
    expect(screen.getByRole('button', { name: 'Add place' })).toBeDisabled()   // with provinces defined, a city needs one
    await user.selectOptions(screen.getByRole('combobox', { name: 'Province of the new city' }), 'pv')
    await user.click(screen.getByRole('button', { name: 'Add place' }))
    await close()

    // The province of an existing city is changed in its own window (step 5.81); a neighbourhood has no such choice
    await user.click(screen.getByRole('button', { name: 'Edit Duhok' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Province of Duhok' }), 'pv')

    // Cities: duplicates are merged into the kept one (customers and everything below move along); a city cannot be moved
    expect(screen.queryByRole('combobox', { name: 'Move Duhok to' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Merge Duhok into' }), 'ci')
    await user.click(screen.getByRole('button', { name: 'Merge Duhok' }))
    expect(await screen.findByText(/AND its settings/)).toBeInTheDocument()
    await answerAsk()   // a city hands over its warehouse, prices, targets, visitor cities and province

    // Below a city: neighbourhoods, and the form adds one under it
    await user.click(screen.getByRole('button', { name: 'Open Erbil' }))
    await screen.findByRole('button', { name: 'Open Ankawa' })
    await user.click(screen.getByRole('button', { name: 'Add under Erbil' }))
    expect(screen.getByRole('heading', { name: 'Add under Erbil' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Province of the new city' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Kind' })).not.toBeInTheDocument()   // only a neighbourhood can go under a city
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Nishtiman')
    await user.click(screen.getByRole('button', { name: 'Add place' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Saved.')   // the window stays open for the next name
    await close()

    // Below a neighbourhood: streets and alleys; the kind is chosen
    await user.click(screen.getByRole('button', { name: 'Open Ankawa' }))
    await screen.findByRole('button', { name: 'Open Main Street' })
    expect(screen.queryByRole('button', { name: 'Open Alley 2' })).not.toBeInTheDocument()   // nothing is below an alley
    await user.click(screen.getByRole('button', { name: 'Add under Ankawa' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'alley')
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Alley 9')
    await user.click(screen.getByRole('button', { name: 'Add place' }))
    await close()

    // Fixing a spelling, moving a street to another neighbourhood, deactivating an alley
    await user.click(screen.getByRole('button', { name: 'Edit Main Street' }))
    await user.type(screen.getByRole('textbox', { name: 'Kurdish name' }), 'شەقامی سەرەکی')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Edit Main Street' }))
    expect(within(screen.getByRole('combobox', { name: 'Move Main Street to' })).getAllByRole('option').map((o) => o.textContent)).toEqual(['', 'Bakhtiari'])   // the other neighbourhoods of the city
    await user.selectOptions(screen.getByRole('combobox', { name: 'Move Main Street to' }), 'bk')
    await user.click(screen.getByRole('button', { name: 'Move Main Street' }))
    await user.click(screen.getByRole('button', { name: 'Deactivate Alley 2' }))

    // Inactive and merged places are shown only on request; a merged one has no actions
    await user.click(screen.getByRole('checkbox', { name: 'Show inactive' }))
    expect(await screen.findByRole('cell', { name: 'Old Street' })).toBeInTheDocument()
    expect(screen.getByText('Merged')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Gone Street' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Activate Old Street' }))

    expect(posts(calls)).toEqual([
      { method: 'POST', path: '/places', body: { parentId: null, kind: 'city', name: 'Koya', ...none, provinceId: 'pv' } },
      { method: 'PUT', path: '/places/du/province', body: { provinceId: 'pv' } },
      { method: 'POST', path: '/places/du/merge', body: { intoPlaceId: 'ci' } },
      { method: 'POST', path: '/places', body: { parentId: 'ci', kind: 'neighbourhood', name: 'Nishtiman', ...none } },
      { method: 'POST', path: '/places', body: { parentId: 'an', kind: 'alley', name: 'Alley 9', ...none } },
      { method: 'PUT', path: '/places/ms', body: { name: 'Main Street', nameCkb: 'شەقامی سەرەکی', nameAr: null, nameEn: null, status: 'active', parentId: null } },
      { method: 'PUT', path: '/places/ms', body: { name: 'Main Street', ...none, status: 'active', parentId: 'bk' } },
      { method: 'PUT', path: '/places/a2', body: { name: 'Alley 2', ...none, status: 'inactive', parentId: null } },
      { method: 'PUT', path: '/places/old', body: { name: 'Old Street', ...none, status: 'active', parentId: null } },
    ])
  })

  it('imports a CSV file, refuses one without valid rows, and exports the tree as CSV and JSON', async () => {
    const manager2: Me = { id: 'm', email: 'm@t1', roles: ['SalesManager'], permissions: ['places.manage'] }
    const { api, calls } = server(manager2, { '/places?limit=2000&kind=city': [], '/places/export?format=csv': 'id,kind\n', '/places/export?format=json': [] }, { '/places/import': json({ created: 5, skipped: 2 }) })
    const downloads: string[] = []
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download)
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Places' }))
    const input = await screen.findByLabelText('Import CSV')

    await user.upload(input, new File(['kind,city,name\nstreet,Erbil,Main\n'], 'bad.csv', { type: 'text/csv' }))   // a street needs its neighbourhood
    expect(await screen.findByRole('alert')).toHaveTextContent('no valid rows')
    expect(posts(calls)).toEqual([])

    const csv = '\uFEFFid,parent_id,kind,city,neighbourhood,street,name,name_ckb,name_ar,name_en,status\r\n'
      + 'x,,city,Erbil,,,Erbil,هەولێر,أربيل,,active\r\n'
      + 'y,x,street,Erbil,Ankawa,,"Main, Street",,,,inactive\r\n'
      + 'z,y,alley,Erbil,Ankawa,Main Street,\'=A1,,,,active\r\n'
    await user.upload(input, new File([csv], 'places.csv', { type: 'text/csv' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Imported: 5 new, 2 already existed.')
    expect(posts(calls)).toEqual([
      {
        method: 'POST',
        path: '/places/import',
        body: {
          rows: [
            { kind: 'city', name: 'Erbil', city: null, neighbourhood: null, street: null, nameCkb: 'هەولێر', nameAr: 'أربيل', nameEn: null, province: null, active: true },
            { kind: 'street', name: 'Main, Street', city: 'Erbil', neighbourhood: 'Ankawa', street: null, nameCkb: null, nameAr: null, nameEn: null, province: null, active: false },
            { kind: 'alley', name: '=A1', city: 'Erbil', neighbourhood: 'Ankawa', street: 'Main Street', nameCkb: null, nameAr: null, nameEn: null, province: null, active: true },
          ],
        },
      },
    ])

    await user.click(screen.getByRole('button', { name: 'Export CSV' }))
    await user.click(screen.getByRole('button', { name: 'Export JSON' }))
    await waitFor(() => expect(downloads).toEqual(['places.csv', 'places.json']))
    expect(calls.filter((c) => c.path.startsWith('/places/export')).map((c) => c.path)).toEqual(['/places/export?format=csv', '/places/export?format=json'])
  })

  it('edits the profile of a customer with lists that follow the places tree', async () => {
    const editor: Me = { id: 'm', email: 'rep@t1', roles: ['SalesRep'], permissions: ['customers.read', 'customers.write'] }
    const path = [{ id: 'ci', kind: 'city', name: 'Erbil' }, { id: 'an', kind: 'neighbourhood', name: 'Ankawa' }, { id: 'ms', kind: 'street', name: 'Main Street' }] as const
    const known = { ...customer, approvalStatus: 'approved', phone: '0750', address: 'By the bridge', placeId: 'ms', placePath: [...path] }
    const { api, calls } = server(editor, {
      '/customers?limit=100': [known],
      '/places?limit=2000&kind=city': [place('ci', 'city', 'Erbil'), place('du', 'city', 'Duhok')],
      '/places?limit=2000&parentId=ci': [place('an', 'neighbourhood', 'Ankawa', 'ci'), place('bk', 'neighbourhood', 'Bakhtiari', 'ci')],
      '/places?limit=2000&parentId=an': [place('ms', 'street', 'Main Street', 'an'), place('a2', 'alley', 'Alley 2', 'an')],
      '/places?limit=2000&parentId=ms': [place('a1', 'alley', 'Alley 1', 'ms')],
      '/places?limit=2000&parentId=du': [],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: /^Quick view/ }))
    await user.click(await screen.findByRole('button', { name: 'Profile' }))
    expect(await screen.findByRole('textbox', { name: 'Mobile / WhatsApp' })).toHaveValue('0750')
    // The saved place and every level above it are chosen; one more list offers what is below the street
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Alley' })).toHaveValue(''))
    expect(screen.getByRole('combobox', { name: 'City' })).toHaveValue('ci')
    expect(screen.getByRole('combobox', { name: 'Neighbourhood' })).toHaveValue('an')

    await user.selectOptions(screen.getByRole('combobox', { name: 'Alley' }), 'a1')
    await user.clear(screen.getByRole('textbox', { name: 'Address note' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(posts(calls)).toEqual([{ method: 'PUT', path: '/customers/c1/profile', body: { phone: '0750', address: null, placeId: 'a1' } }])
  })

  it('drops the lists below a changed level and saves the most precise choice', async () => {
    const editor: Me = { id: 'm', email: 'rep@t1', roles: ['SalesRep'], permissions: ['customers.read', 'customers.write'] }
    const known = { ...customer, approvalStatus: 'approved', placeId: 'ms', placePath: [{ id: 'ci', kind: 'city', name: 'Erbil' }, { id: 'an', kind: 'neighbourhood', name: 'Ankawa' }, { id: 'ms', kind: 'street', name: 'Main Street' }] }
    const { api, calls } = server(editor, {
      '/customers?limit=100': [known],
      '/places?limit=2000&kind=city': [place('ci', 'city', 'Erbil'), place('du', 'city', 'Duhok')],
      '/places?limit=2000&parentId=ci': [place('an', 'neighbourhood', 'Ankawa', 'ci')],
      '/places?limit=2000&parentId=an': [place('ms', 'street', 'Main Street', 'an')],
      '/places?limit=2000&parentId=ms': [],
      '/places?limit=2000&parentId=du': [],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: /^Quick view/ }))
    await user.click(await screen.findByRole('button', { name: 'Profile' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Street' })).toHaveValue('ms'))

    // Another city: the neighbourhood and street lists of the old one are gone and Duhok has nothing below it yet
    await user.selectOptions(screen.getByRole('combobox', { name: 'City' }), 'du')
    await waitFor(() => expect(screen.queryByRole('combobox', { name: 'Street' })).not.toBeInTheDocument())
    expect(screen.queryByRole('combobox', { name: 'Neighbourhood' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(posts(calls)).toEqual([{ method: 'PUT', path: '/customers/c1/profile', body: { phone: null, address: null, placeId: 'du' } }])
  })

  it('saves the contact person, second phone and note on their own route, only when they changed', async () => {
    const editor: Me = { id: 'm', email: 'rep@t1', roles: ['SalesRep'], permissions: ['customers.read', 'customers.write'] }
    const known = { ...customer, approvalStatus: 'approved', contactName: null, phone2: null, notes: 'Old' }
    const { api, calls } = server(editor, { '/customers?limit=100': [known], '/places?limit=2000&kind=city': [] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: /^Quick view/ }))
    await user.click(await screen.findByRole('button', { name: 'Profile' }))
    await user.type(await screen.findByRole('textbox', { name: 'Contact person' }), ' Dr. Ali ')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    expect(posts(calls)[1]).toEqual({ method: 'PUT', path: '/customers/c1/contact', body: { contactName: 'Dr. Ali', phone2: null, notes: 'Old' } })
  })

  it('searches customers by name, code or phone from two characters on', async () => {
    const { api, calls } = server(manager, { '/customer-approvals': [], '/customers?limit=100': [{ ...customer, approvalStatus: 'approved' }], '/customers?limit=100&q=sh': [{ ...customer, id: 'c7', code: 'S-7', approvalStatus: 'approved' }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.type(await screen.findByRole('textbox', { name: 'Search: name, code, phone, clinic, address, city or owner' }), 's')
    expect(calls.some((c) => c.path.includes('q='))).toBe(false)
    await user.type(screen.getByRole('textbox', { name: 'Search: name, code, phone, clinic, address, city or owner' }), 'h')
    expect(await screen.findByText('S-7')).toBeInTheDocument()
  })

  it('opens the details of a customer beside the list and shows the city, phone and specialty columns', async () => {
    const full = { ...customer, id: 'c9', approvalStatus: 'approved', phone: '0750 111 2233', specialty: 'ent', placePath: [{ id: 'p1', kind: 'city', name: 'Erbil' }] }
    const { api } = server(manager, { '/customer-approvals': [], '/customers?limit=100': [full] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    expect(await screen.findByText('0750 111 2233')).toBeInTheDocument()
    expect(screen.getByText('Erbil')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: new RegExp(`Open ${customer.name}`) })).toHaveAttribute('target', '_blank')   // the name opens the customer file in a new tab
    await user.click(await screen.findByRole('button', { name: `Quick view of ${customer.name}` }))
    const sheet = await screen.findByRole('dialog', { name: new RegExp(customer.name) })   // a sheet beside the list, which stays behind it
    expect(within(sheet).getByRole('link', { name: 'Open the whole file' })).toHaveAttribute('href', '#/customer/c9')
    await user.click(within(sheet).getByRole('button', { name: 'Close window' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('0750 111 2233')).toBeInTheDocument()
  })

  it('sends a manager message to a group or to chosen people and shows how many people it reached; others see no form', async () => {
    const sm: Me = { id: 'm', email: 'sm@t1', roles: ['SalesManager'], permissions: ['notifications.send', 'user.manageroles', 'customers.read'] }
    const quiet = { '/notifications/unread-count': { count: 0 }, '/notifications?limit=200': [], '/channels': { enabled: false, botUsername: null, telegramLinked: false } }
    const { api, calls } = server(sm, { ...quiet, '/roles': [{ id: 'r1', name: 'SalesRep', dataScope: 'region' }], '/regions': [{ id: 'g1', name: 'Erbil' }], '/teams': [{ id: 't1', name: 'Team A', regionId: 'g1' }], '/users': [rep] },
      { '/notifications/send': json({ recipients: 4 }) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Notifications' }))
    await user.click(await screen.findByRole('button', { name: 'Send a message to staff' }))
    await user.type(await screen.findByRole('textbox', { name: 'Message' }), ' Meeting at 9 ')
    await user.click(screen.getByRole('button', { name: 'Send message' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Sent to 4 people')
    await user.selectOptions(screen.getByLabelText('Send to'), 'filters')
    await user.selectOptions(await screen.findByLabelText('Role'), 'SalesRep')
    await user.selectOptions(screen.getByLabelText('Region'), 'g1')
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Hi team')
    await user.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(2))
    await user.clear(screen.getByRole('textbox', { name: 'Message' }))   // the canned answer can be read once only, so the form is not cleared after the second send
    await user.selectOptions(screen.getByLabelText('Send to'), 'people')
    await user.click(await screen.findByRole('checkbox', { name: 'rep@t1' }))
    await user.type(screen.getByRole('textbox', { name: 'Message' }), 'Call me')
    await user.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(posts(calls)).toHaveLength(3))
    expect(posts(calls).map((c) => c.body)).toEqual([
      { message: 'Meeting at 9', everyone: true },
      { message: 'Hi team', role: 'SalesRep', regionId: 'g1' },
      { message: 'Call me', userIds: ['u1'] },
    ])
  })

  it('shows a manager message in the list as who wrote what, and gives no send form without the permission', async () => {
    const reader: Me = { id: 'r', email: 'r@t1', roles: ['SalesRep'], permissions: ['customers.read'] }
    const message = { id: 'n1', kind: 'manager.message', entityId: 'Meeting at 9', actorId: 'm', actorEmail: 'boss@t1', customerCode: null, customerName: null, createdAt: '2026-10-18T08:00:00Z', readAt: null }
    const { api } = server(reader, { '/notifications/unread-count': { count: 1 }, '/notifications?limit=200': [message], '/channels': { enabled: false, botUsername: null, telegramLinked: false } })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText('boss@t1: Meeting at 9')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send message' })).not.toBeInTheDocument()
  })

  it('shows the customer profile read-only without customers.write', async () => {
    const reader: Me = { id: 'f', email: 'finance@t1', roles: ['FinanceManager'], permissions: ['customers.read'] }
    const { api } = server(reader, {
      '/customers?limit=100': [{ ...customer, approvalStatus: 'approved', phone: '0750', placeId: 'ci', placePath: [{ id: 'ci', kind: 'city', name: 'Erbil' }] }],
      '/places?limit=2000&kind=city': [place('ci', 'city', 'Erbil')],
      '/places?limit=2000&parentId=ci': [],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Customers' }))
    await user.click(await screen.findByRole('button', { name: /^Quick view/ }))
    await user.click(await screen.findByRole('button', { name: 'Profile' }))
    expect(await screen.findByRole('textbox', { name: 'Mobile / WhatsApp' })).toBeDisabled()
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'City' })).toBeDisabled())
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('shows the unread count, lists the messages and marks them read', async () => {
    const supervisor: Me = { id: 's', email: 'sv@t1', roles: ['Supervisor'], permissions: ['customers.read'] }
    const message = (id: string, kind: 'customer.profile_changed' | 'customer.location_changed', readAt: string | null) => ({
      id, kind, entityId: 'c1', actorId: 'u1', actorEmail: id === 'n3' ? null : 'rep@t1', customerCode: id === 'n3' ? null : 'P-1', customerName: id === 'n3' ? null : 'Shifa',
      createdAt: '2026-10-05T07:30:00Z', readAt,
    })
    const { api, calls } = server(supervisor, {
      '/notifications/unread-count': { count: 2 },
      '/notifications?limit=200': [message('n1', 'customer.profile_changed', null), message('n2', 'customer.location_changed', '2026-10-05T08:00:00Z'), message('n3', 'customer.profile_changed', null)],
    })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Notifications (2)' }))

    expect(await screen.findByText('rep@t1 changed the profile of P-1 · Shifa')).toBeInTheDocument()
    expect(screen.getByText('rep@t1 changed the location of P-1 · Shifa')).toBeInTheDocument()
    expect(screen.getByText('someone changed the profile of a customer')).toBeInTheDocument()   // a message without names still reads well
    expect(screen.getByText('2 unread')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Mark read' })).toHaveLength(2)              // the read one has no button

    // The tabs count the messages of their part; a message opens the customer's file, but no page this user may not open.
    expect(screen.getByRole('tab', { name: /^Customers\s*3$/ })).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /^Unread\s*2$/ }))
    expect(screen.queryByText('rep@t1 changed the location of P-1 · Shifa')).not.toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /^Returns and transfers\s*0$/ }))
    expect(screen.getByText('Nothing in this part.')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /^All\s*3$/ }))
    expect(screen.getAllByRole('button', { name: 'Open the customer' })).toHaveLength(3)

    await user.click(screen.getAllByRole('button', { name: 'Mark read' })[0]!)
    await user.click(screen.getByRole('button', { name: 'Mark all read' }))
    expect(posts(calls).map((c) => c.path)).toEqual(['/notifications/n1/read', '/notifications/read-all'])
  })

  it('shows no number on the Notifications tab when nothing is unread, and survives a failing count', async () => {
    const { api } = server(manager, { '/notifications/unread-count': { count: 0 } })
    render(<App api={api} />)
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument()
    const { api: failing } = server(manager, {})   // the count route answers 404
    render(<App api={failing} />)
    expect(await screen.findAllByRole('button', { name: 'Notifications' })).toHaveLength(2)
  })

  it('manages regions, teams and members', async () => {
    const salesManager: Me = { id: 'm', email: 'manager@t1', roles: ['SalesManager'], permissions: ['regions.manage', 'regions.read', 'sessions.kill', 'teams.manage', 'teams.read'] }
    const regions = [{ id: 'r', name: 'Erbil' }, { id: 'r2', name: 'Baghdad' }]
    const { api, calls } = server(salesManager, { '/regions': regions, '/teams': [{ id: 't', name: 'Team A', regionId: 'r' }], '/users': [rep, { ...rep, id: 'u2', email: 'rep2@t1', teamId: null, teamName: null }] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Regions & teams' }))
    await user.click(await screen.findByRole('button', { name: 'Add region' }))
    await user.type(screen.getByLabelText('New region name'), ' Basra ')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add region' }))
    await user.click(await screen.findByRole('button', { name: 'Edit Team A' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Region of Team A' }), 'r2')
    await user.click(await screen.findByRole('button', { name: 'Remove rep@t1 from Team A' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Add member to Team A' }), 'u2')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Close window' }))
    await user.click(screen.getByRole('button', { name: 'Add team' }))
    await user.type(screen.getByLabelText('New team name'), 'Team C')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Region of the new team' }), 'r2')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add team' }))
    expect(posts(calls)).toEqual([
      { method: 'POST', path: '/regions', body: { name: 'Basra' } },
      { method: 'PUT', path: '/teams/t/region', body: { regionId: 'r2' } },
      { method: 'DELETE', path: '/teams/t/members/u1', body: undefined },
      { method: 'PUT', path: '/teams/t/members/u2', body: undefined },
      { method: 'POST', path: '/teams', body: { name: 'Team C', regionId: 'r2' } },
    ])
  })

  it('chooses the team leader among the supervisors of the team and shows it', async () => {
    const salesManager: Me = { id: 'm', email: 'manager@t1', roles: ['SalesManager'], permissions: ['regions.manage', 'regions.read', 'sessions.kill', 'teams.manage', 'teams.read'] }
    const supervisor = { ...rep, id: 'u3', email: 'sup@t1', roles: ['Supervisor'] }
    const { api, calls } = server(salesManager, { '/regions': [{ id: 'r', name: 'Erbil' }], '/teams': [{ id: 't', name: 'Team A', regionId: 'r', leaderUserId: null, leaderEmail: null }], '/users': [rep, supervisor] })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Regions & teams' }))
    expect(await screen.findByText(/Team leader: No leader/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit Team A' }))
    const choose = await screen.findByRole('combobox', { name: 'Leader of Team A' })
    expect(within(choose).queryByRole('option', { name: 'rep@t1' })).not.toBeInTheDocument()   // not a supervisor
    await user.selectOptions(choose, 'u3')
    expect(posts(calls)).toEqual([{ method: 'PUT', path: '/teams/t/leader', body: { userId: 'u3' } }])
  })

  it('shows regions and teams read-only without manage permissions', async () => {
    const { api, calls } = server({ id: 'x', email: 'ceo@t1', roles: ['CompanyManager'], permissions: ['regions.read', 'teams.read'] }, { '/regions': [{ id: 'r', name: 'Erbil' }], '/teams': [{ id: 't', name: 'Team A', regionId: 'r' }] })
    render(<App api={api} />)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Regions & teams' }))
    expect(await screen.findByText('Team A')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('combobox').map((c) => c.getAttribute('aria-label'))).toEqual(['Language', 'Theme'])
    expect(calls.some((c) => c.path === '/users')).toBe(false)
  })

  it('says so when there are no users, regions or teams yet (a new company starts empty)', async () => {
    const { api } = server({ id: 'x', email: 'ceo@t1', roles: ['CompanyManager'], permissions: ['sessions.kill', 'regions.read', 'teams.read'] }, { '/users': [], '/regions': [], '/teams': [] })
    render(<App api={api} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Users' }))
    expect(await screen.findByText('No users.')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Regions & teams' }))
    expect(await screen.findByText('No regions yet.')).toBeInTheDocument()
    expect(screen.getByText('No teams yet.')).toBeInTheDocument()
  })
})

describe('Telegram link (step 3.4)', () => {
  const staff: Me = { id: 's', email: 'sv@t1', roles: ['Supervisor'], permissions: ['customers.read'] }
  const base = { '/notifications/unread-count': { count: 0 }, '/notifications?limit=200': [], '/notifications/choices': { muted: [] } }

  it('says the channel is off and offers nothing while the company has not turned it on', async () => {
    const { api } = server(staff, { ...base, '/channels': { enabled: false, botUsername: null, telegramLinked: false } })
    render(<App api={api} />)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Notifications' }))
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Preferences' }))
    expect(await screen.findByText('Telegram messages are not turned on for this company.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Connect Telegram' })).not.toBeInTheDocument()
  })

  it('gives a one-time code and a link to the company bot, then shows the link once Telegram confirmed it, and disconnects', async () => {
    const data: Record<string, unknown> = { ...base, '/channels': { enabled: true, botUsername: 'lifedrop_bot', telegramLinked: false } }
    const { api, calls } = server(staff, data, { '/channels/telegram/link': json({ code: 'acme_k3m9q2x7wb4d', botUsername: 'lifedrop_bot', expiresAt: '2026-10-07T12:15:00Z' }) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Notifications' }))
    await user.click(await screen.findByRole('button', { name: 'Preferences' }))
    await user.click(await screen.findByRole('button', { name: 'Connect Telegram' }))

    expect(await screen.findByRole('link', { name: 'Open Telegram and press Start' })).toHaveAttribute('href', 'https://t.me/lifedrop_bot?start=acme_k3m9q2x7wb4d')
    expect(screen.getByText('/start acme_k3m9q2x7wb4d')).toBeInTheDocument()
    expect(screen.getByText('Or send this message to @lifedrop_bot:')).toBeInTheDocument()
    expect(screen.getByText('Messages contain customer names and codes and pass through Telegram. Connect only your own private chat.')).toBeInTheDocument()

    data['/channels'] = { enabled: true, botUsername: 'lifedrop_bot', telegramLinked: true }   // the user pressed Start in Telegram
    await user.click(screen.getByRole('button', { name: 'I did it: check again' }))
    expect(await screen.findByText('Telegram is connected: these messages also arrive in your Telegram.')).toBeInTheDocument()
    expect(screen.queryByText('/start acme_k3m9q2x7wb4d')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(posts(calls).map((c) => c.path)).toEqual(['/channels/telegram/link', '/channels/telegram/unlink'])
  })

  it('shows the error when the code cannot be made', async () => {
    const { api } = server(staff, { ...base, '/channels': { enabled: true, botUsername: null, telegramLinked: false } }, { '/channels/telegram/link': json({ code: 'SERVICE_UNAVAILABLE' }, 503) })
    const user = userEvent.setup()
    render(<App api={api} />)
    await user.click(await screen.findByRole('button', { name: 'Notifications' }))
    await user.click(await screen.findByRole('button', { name: 'Preferences' }))
    await user.click(await screen.findByRole('button', { name: 'Connect Telegram' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText(/^\/start /)).not.toBeInTheDocument()
  })
})
