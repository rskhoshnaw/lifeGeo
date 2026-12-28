import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App.tsx'
import { ApiClient } from './api/client.ts'
import { answerAsk } from './test-ask.ts'
import { applyTheme } from './lib/theme.ts'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const order = (id: string, number: string, more = {}) => ({ id, number, customerId: 'c1', customerCode: 'P-1', customerName: 'Shifa', warehouseName: 'Erbil', createdBy: 'x', status: 'placed', currency: 'IQD', total: 1000, createdAt: '2026-12-20T08:00:00Z', items: [], ...more })
const shifa = { id: '11111111-1111-4111-8111-111111111111', type: 'pharmacy', code: 'P-1', name: 'Shifa', status: 'located', createdAt: '2026-10-04T08:00:00Z', regionId: 'r', approvalStatus: 'approved', phone: null, address: null, placeId: null, placePath: null, priority: 'normal' }
const product = { id: 'x1', code: 'SH-1', name: 'Shampoo', unit: 'box', currency: 'IQD', basePrice: 1500, status: 'active' }

function open(permissions: string[], data: Record<string, unknown> = {}, hiddenModules: string[] = []) {
  const calls: string[] = []
  const net = { down: false }
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('https://api.test', '')
    if (net.down) throw new TypeError('Failed to fetch')
    if (path === '/auth/refresh') return json({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' })
    if (path.startsWith('/company-config')) return json({ industry: 'pharma', hiddenModules, texts: {} })
    if (path === '/me') return json({ id: 'm', email: 'm@t1', roles: ['SalesManager'], permissions })
    calls.push(`${init?.method ?? 'GET'} ${path}${init?.body ? ` ${String(init.body)}` : ''}`)
    const answer = data[path]
    if (answer instanceof Response) return answer.clone()
    if ((init?.method ?? 'GET') !== 'GET') return new Response(null, { status: 204 })
    return path in data ? json(answer) : json({ code: 'NOT_FOUND' }, 404)
  }) as typeof fetch
  sessionStorage.clear()
  sessionStorage.setItem('lifedrop.refresh', 'r0')
  sessionStorage.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: 'm@t1' }))
  render(<App api={new ApiClient('https://api.test', fetcher, sessionStorage)} />)
  return { calls, net, user: userEvent.setup() }
}
const records = {
  '/customers?limit=100&q=sh': [shifa], '/customers?limit=100&q=Sh': [shifa], '/products?q=Sh': [product],
  '/orders?limit=100': [order('o1', 'O-1'), order('o2', 'O-2', { customerName: 'Other', customerCode: 'P-2' })], '/orders?limit=50': [], '/orders/o1': order('o1', 'O-1'),
}
async function search(user: ReturnType<typeof userEvent.setup>, text: string) {
  await screen.findByRole('button', { name: /^Search pages/ })
  await user.keyboard('{Control>}k{/Control}')
  await user.type(screen.getByRole('combobox', { name: /^Search pages/ }), text)
}

afterEach(() => window.history.replaceState(null, '', '/'))

describe('search of the top bar (step 5.144)', () => {
  it('finds a customer, an order and opens the chosen order', async () => {
    const { user, calls } = open(['customers.read', 'orders.read'], records)
    await search(user, 'Sh')
    expect(await screen.findByRole('option', { name: /O-1/ })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /^Shifa.*P-1/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /O-2/ })).not.toBeInTheDocument()
    expect(screen.getByText('Orders (among the latest 100)')).toBeInTheDocument()
    expect(calls.some((c) => c.includes('/products'))).toBe(false)   // no catalog.read: the server is not even asked
    await user.click(screen.getByRole('option', { name: /O-1/ }))
    expect(await screen.findByRole('list', { name: 'Stages of the order' })).toBeInTheDocument()
  })

  it('opens the file of a customer, and leaves out orders of a user without orders.read and of a company without orders', async () => {
    const { user, calls } = open(['customers.read', 'orders.create'], records)
    await search(user, 'Sh')
    await user.click(await screen.findByRole('option', { name: /Shifa/ }))
    expect(window.location.hash).toBe(`#/customer/${shifa.id}`)
    expect(calls).not.toContain('GET /orders?limit=100')
  })

  it('does not search a part the company switched off', async () => {
    const { user, calls } = open(['customers.read', 'orders.read'], records, ['orders'])
    await search(user, 'Sh')
    expect(await screen.findByRole('option', { name: /Shifa/ })).toBeInTheDocument()
    expect(calls).not.toContain('GET /orders?limit=100')
  })

  it('names what could not be searched and still shows the rest', async () => {
    const { user } = open(['customers.read', 'orders.read'], { ...records, '/orders?limit=100': json({}, 500) })
    await search(user, 'Sh')
    expect(await screen.findByRole('option', { name: /Shifa/ })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Could not be searched now: Orders')
  })
})

describe('quick create (step 5.144)', () => {
  it('offers only what the user may make, and opens the form of the page, also a second time', async () => {
    const { user } = open(['orders.read', 'orders.create', 'payments.read'], { '/orders?limit=50': [], '/payments?limit=50': [] })
    await user.click(await screen.findByRole('button', { name: 'Quick create' }))
    const menu = screen.getByRole('button', { name: 'Quick create' }).parentElement!
    expect(within(menu).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['New order'])   // payments.read may look, not record
    await user.click(within(menu).getByRole('button', { name: 'New order' }))
    expect(await screen.findByRole('dialog', { name: 'New order' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close window' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Quick create' }))
    await user.click(within(menu).getByRole('button', { name: 'New order' }))
    expect(await screen.findByRole('dialog', { name: 'New order' })).toBeInTheDocument()
  })

  it('is not there for somebody who may only read', async () => {
    open(['orders.read'], { '/orders?limit=50': [] })
    await screen.findByRole('button', { name: 'Orders' })
    expect(screen.queryByRole('button', { name: 'Quick create' })).not.toBeInTheDocument()
  })
})

describe('connection to the server (step 5.144)', () => {
  it('shows Synced, says when the connection is lost, and recovers with "Try again"', async () => {
    const { user, net } = open(['orders.read'], { '/orders?limit=50': [], '/notifications/unread-count': { count: 0 } })
    expect((await screen.findAllByText('Synced')).length).toBeGreaterThan(0)
    net.down = true
    await user.click(await screen.findByRole('button', { name: 'Orders' }))
    expect(await screen.findByText(/connection to the server is lost/)).toBeInTheDocument()
    expect(screen.queryByText('Synced')).not.toBeInTheDocument()
    net.down = false
    await user.click(screen.getAllByRole('button', { name: 'Try again' })[0]!)
    expect((await screen.findAllByText('Synced')).length).toBeGreaterThan(0)
    expect(screen.queryByText(/connection to the server is lost/)).not.toBeInTheDocument()
  })
})

describe('many orders and payments at once (step 5.144)', () => {
  it('cancels only the ticked orders that may still be cancelled, with one reason', async () => {
    const list = [order('o1', 'O-1'), order('o2', 'O-2', { status: 'delivered' }), order('o3', 'O-3', { status: 'ready' })]
    const { user, calls } = open(['orders.read', 'orders.cancel'], { '/orders?limit=50': list, '/orders/o3/cancel': json({}, 409) })
    await user.click(await screen.findByRole('button', { name: 'Orders' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Select all rows' }))
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel 2 orders' }))
    await answerAsk(['Shop closed'])
    await waitFor(() => expect(calls.filter((c) => c.startsWith('POST'))).toEqual(['POST /orders/o1/cancel {"reason":"Shop closed"}', 'POST /orders/o3/cancel {"reason":"Shop closed"}']))
    expect(await screen.findByText('1 done.')).toBeInTheDocument()
    expect(screen.getByText('1 not done:').closest('[role="alert"]')).toHaveTextContent('O-3')
    expect(screen.getByRole('checkbox', { name: 'Select O-3' })).toBeChecked()   // what failed stays ticked
    expect(screen.getByRole('checkbox', { name: 'Select O-1' })).not.toBeChecked()
  })

  it('confirms ticked payments after showing the amounts, and only for the finance manager', async () => {
    const pay = (id: string, status: string) => ({ id, number: `PAY-${id}`, customerCode: 'P-1', customerName: 'Shifa', method: 'cash', currency: 'IQD', amount: 5000, status, createdAt: '2026-12-20T08:00:00Z' })
    const data = { '/payments?limit=50': [pay('1', 'collected'), pay('2', 'confirmed')] }
    const { user, calls } = open(['payments.read', 'payments.manage'], data)
    await user.click(await screen.findByRole('button', { name: 'Payments' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Select all rows' }))
    await user.click(screen.getByRole('button', { name: 'Confirm 1 payments received' }))
    expect(within(await screen.findByRole('dialog')).getByRole('listitem')).toHaveTextContent('PAY-1 · Shifa · 5,000 IQD')
    await answerAsk()
    await waitFor(() => expect(calls.filter((c) => c.startsWith('POST'))).toEqual(['POST /payments/1/confirm']))
  })

  it('gives a reader the CSV only', async () => {
    const { user } = open(['orders.read'], { '/orders?limit=50': [order('o1', 'O-1')] })
    await user.click(await screen.findByRole('button', { name: 'Orders' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Select O-1' }))
    expect(screen.getByRole('button', { name: 'Download as CSV' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Cancel/ })).not.toBeInTheDocument()
  })
})

describe('theme like the device (step 5.144)', () => {
  it('is dark when the device is dark', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('dark') }))
    applyTheme({ palette: 'pine', mode: 'system' })
    expect(document.documentElement).toHaveAttribute('data-mode', 'dark')
    vi.unstubAllGlobals()
    applyTheme({ palette: 'pine', mode: 'system' })
    expect(document.documentElement).toHaveAttribute('data-mode', 'light')
    applyTheme({ palette: 'current', mode: 'light' })
  })
})

describe('the address of the open page (design guide 2.4)', () => {
  it('stays on the page after a reload, goes back with the browser and names the page in the title', async () => {
    window.history.replaceState(null, '', '#/orders')
    const { user } = open(['orders.read', 'returns.read'], { '/orders?limit=50': [], '/returns?limit=50': [], '/returns?limit=50&status=requested': [] })
    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeInTheDocument()
    expect(document.title).toBe('Orders · LifeDrop')
    await user.click(screen.getByRole('button', { name: 'Returns' }))
    expect(window.location.hash).toBe('#/returns')
    expect(await screen.findByRole('heading', { name: 'Customer returns' })).toBeInTheDocument()
    window.history.back()
    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeInTheDocument()
  })

  it('refuses a page that the role does not include, and does not ask the server for it', async () => {
    window.history.replaceState(null, '', '#/payments')
    const { calls } = open(['orders.read'])
    expect(await screen.findByText('Your role does not include this. Ask your manager if you need it.')).toBeInTheDocument()
    expect(calls.filter((c) => c.includes('/payments'))).toEqual([])
  })

  it('shows in the system overview only the pages of the role as buttons', async () => {
    window.history.replaceState(null, '', '#/systemOverview')
    const { user } = open(['user.manageroles', 'orders.read'], { '/orders?limit=50': [] })
    const row = await screen.findByRole('row', { name: /^Sales/ })
    expect(within(row).queryByRole('button', { name: 'Returns' })).not.toBeInTheDocument()
    expect(within(row).getByText('Returns')).toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'Orders' }))
    expect(window.location.hash).toBe('#/orders')
  })
})

describe('the letters and the parts of the page search', () => {
  it('opens a page with G and its letter, but not while somebody types or for a page outside the role', async () => {
    const { user } = open(['orders.read', 'returns.read'], { '/orders?limit=50': [], '/returns?limit=50': [] })
    await screen.findByRole('button', { name: /^Search pages/ })
    await user.keyboard('[KeyG][KeyR]')
    expect(window.location.hash).toBe('#/returns')
    await user.keyboard('[KeyG][KeyU]')
    expect(window.location.hash).toBe('#/returns')
    await user.type(screen.getByRole('searchbox'), 'go')
    expect(window.location.hash).toBe('#/returns')
  })

  it('shows one part of the results at a time', async () => {
    const { user } = open(['orders.read', 'customers.read', 'orders.create'], records)
    await search(user, 'Sh')
    expect(await screen.findByRole('option', { name: /O-1/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Records' }))
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.id)).toEqual([`customer-${shifa.id}`, 'order-o1'])
    await user.click(screen.getByRole('button', { name: 'Pages' }))
    expect(screen.queryByRole('option', { name: /O-1/ })).not.toBeInTheDocument()
  })
})
