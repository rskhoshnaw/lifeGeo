import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App.tsx'
import { ApiClient } from '../api/client.ts'
import type { Me, Order } from '../api/admin.ts'
import { OrderSteps } from '../components/OrderSteps.tsx'
import { answerDialogs } from '../test-dialogs.ts'

// The parts of the top bar and the tables that came with design stage 4 (plan step 5.144): quick create, search over records, synced, choosing rows, the steps of an order.
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const customerId = '11111111-1111-4111-8111-111111111111'
const order = (n: number, status: string, extra: object = {}) => ({
  id: `o${n}`, number: `O-00000${n}`, customerId, customerCode: `P-${n}`, customerName: n === 1 ? 'Shifa' : 'Azadi', visitId: null, warehouseId: 'w1', warehouseName: 'Erbil', createdBy: 'other', createdByEmail: 'rep@t1',
  status, currency: 'IQD', total: 1000 * n, note: null, cancelReason: null, createdAt: '2026-10-06T08:00:00Z', items: [], ...extra,
}) as unknown as Order
const customer = { id: customerId, type: 'pharmacy', code: 'P-1', name: 'Shifa', status: 'located', createdAt: '2026-10-04T08:00:00Z', regionId: 'r', approvalStatus: 'approved', phone: null, address: null, placeId: null, placePath: null, priority: 'normal' }
const lists: Record<string, unknown> = {
  '/orders?limit=50': [order(1, 'placed'), order(2, 'delivered'), order(3, 'ready')], '/orders?limit=100': [order(1, 'placed'), order(2, 'delivered'), order(3, 'ready')], '/orders/o2': order(2, 'delivered'),
  '/customers?limit=100&q=shi': [customer], '/products?q=shi': [], '/warehouses': [], '/warehouses/for-order': [], '/customers?limit=100': [customer],
}

function open(permissions: string[], answer: (path: string, method: string) => Response | undefined | Promise<Response> = () => undefined) {
  const calls: { method: string; path: string; body: unknown }[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input).replace('https://api.test', '')
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
    const own = answer(path, method)
    if (own) return own
    if (path === '/auth/refresh') return json({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' })
    if (path === '/me') return json({ id: 'me', email: 'm@t1', roles: ['SalesManager'], permissions } satisfies Me)
    if (method !== 'GET') return new Response(null, { status: 204 })
    return path in lists ? json(lists[path]) : json({ code: 'NOT_FOUND' }, 404)
  }) as typeof fetch
  sessionStorage.clear()
  sessionStorage.setItem('lifedrop.refresh', 'r0')
  sessionStorage.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'T1', email: 'm@t1' }))
  render(<App api={new ApiClient('https://api.test', fetcher, sessionStorage)} />)
  return { calls, user: userEvent.setup(), sent: () => calls.filter((c) => c.method !== 'GET' && c.path !== '/auth/refresh') }
}
afterEach(() => {
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('quick create', () => {
  it('offers only what this user may make, and opens the form of the page, also when the page is already open', async () => {
    const { user } = open(['orders.read', 'orders.create', 'customers.read', 'payments.read'])
    const make = await screen.findByRole('button', { name: 'Create new' })
    await user.click(make)
    const menu = make.parentElement!
    expect(within(menu).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['Order'])
    await user.click(within(menu).getByRole('button', { name: 'Order' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'New order' })).getByRole('button', { name: 'Close window' }))
    expect(screen.queryByRole('dialog', { name: 'New order' })).not.toBeInTheDocument()
    await user.click(make)
    await user.click(within(menu).getByRole('button', { name: 'Order' }))
    expect(await screen.findByRole('dialog', { name: 'New order' })).toBeInTheDocument()
  })

  it('is not there for a user who may make nothing', async () => {
    open(['orders.read'])
    await screen.findByRole('button', { name: 'Orders' })
    expect(screen.queryByRole('button', { name: 'Create new' })).not.toBeInTheDocument()
  })
})

describe('search over records', () => {
  const search = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
    await screen.findByRole('button', { name: 'Orders' })
    await user.keyboard('{Control>}k{/Control}')
    await user.type(screen.getByRole('combobox', { name: 'Search pages and records…' }), text)
  }

  it('finds customers, orders and products with the lists of the API and opens what was found', async () => {
    const { user, calls } = open(['orders.read', 'customers.read', 'catalog.read'])
    await search(user, 'shi')
    expect(within(await screen.findByRole('group', { name: 'Customers' })).getByRole('option')).toHaveTextContent('Shifa')
    expect(within(screen.getByRole('group', { name: /^Orders/ })).getAllByRole('option')).toHaveLength(1)
    expect(calls.filter((c) => c.path.startsWith('/customers?limit=100&q='))).toHaveLength(1)   // asked once, not per letter
    await user.click(within(screen.getByRole('group', { name: 'Customers' })).getByRole('option'))
    await waitFor(() => expect(window.location.hash).toBe(`#/customer/${customerId}`))
  })

  it('opens the order that was found', async () => {
    const { user } = open(['orders.read'])
    await search(user, '000002')
    await user.click(await screen.findByRole('option', { name: /O-000002/ }))
    expect(await screen.findByRole('dialog', { name: 'Details of O-000002' })).toBeInTheDocument()
  })

  it('does not ask for what the user may not read, and says which part could not be searched', async () => {
    const { user, calls } = open(['orders.read'], (path) => (path === '/orders?limit=100' ? json({}, 500) : undefined))
    await search(user, 'shi')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not search in: Orders')
    expect(calls.some((c) => c.path.startsWith('/customers') || c.path.startsWith('/products'))).toBe(false)
  })
})

describe('synced', () => {
  it('turns red when a request gets no answer and green again after the next answer', async () => {
    let down = false
    const { user } = open(['orders.read'], () => (down ? Promise.reject(new TypeError('no network')) : undefined))
    expect(await screen.findByRole('button', { name: 'Synced' })).toBeInTheDocument()
    down = true
    await user.click(screen.getByRole('button', { name: 'Orders' }))
    const red = await screen.findByRole('button', { name: 'No connection. Try again' })
    expect(await screen.findByText('No connection to the server')).toBeInTheDocument()
    down = false
    await user.click(red)
    expect(await screen.findByRole('button', { name: 'Synced' })).toBeInTheDocument()
  })
})

describe('choosing rows', () => {
  const orders = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Orders' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Select all rows shown' }))
  }

  it('cancels only the chosen orders that can still be cancelled, with a reason, and names the ones that failed', async () => {
    const asked = answerDialogs('Wrong price')
    const { user, sent } = open(['orders.read', 'orders.cancel'], (path) => (path === '/orders/o3/cancel' ? json({ code: 'X' }, 409) : undefined))
    await orders(user)
    expect(screen.getByRole('region', { name: '3 selected' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel orders (2)' }))   // the delivered one is not among them
    expect(await screen.findByText('Done: 1')).toBeInTheDocument()
    expect(screen.getByText(/^Not done: O-000003/)).toBeInTheDocument()
    expect(asked).toHaveBeenCalledWith('Reason for cancelling 2 orders')
    expect(sent()).toEqual([{ method: 'POST', path: '/orders/o1/cancel', body: { reason: 'Wrong price' } }, { method: 'POST', path: '/orders/o3/cancel', body: { reason: 'Wrong price' } }])
    expect(screen.queryByRole('region', { name: /selected/ })).not.toBeInTheDocument()
  })

  it('does nothing without a reason', async () => {
    answerDialogs(null)
    const { user, sent } = open(['orders.read', 'orders.cancel'])
    await orders(user)
    await user.click(screen.getByRole('button', { name: 'Cancel orders (2)' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(sent()).toEqual([])
  })

  it('offers no cancel to a reader', async () => {
    const { user } = open(['orders.read'])
    await orders(user)
    expect(screen.getByRole('button', { name: 'CSV of the selected' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cancel orders/ })).not.toBeInTheDocument()
  })

  it('confirms the chosen payments that still wait', async () => {
    const asked = answerDialogs(true)
    const pay = (id: string, status: string) => ({ id, number: `P-${id}`, customerId, customerCode: 'P-1', customerName: 'Shifa', orderId: null, orderNumber: null, method: 'cash', currency: 'IQD', amount: 5, reference: null, note: null, status, receivedByEmail: null, confirmedByEmail: null, closedReason: null, createdAt: '2026-10-06T08:00:00Z' })
    const { user, sent } = open(['payments.read', 'payments.manage'], (path) => (path === '/payments?limit=50' ? json([pay('1', 'collected'), pay('2', 'confirmed')]) : undefined))
    await user.click(await screen.findByRole('button', { name: 'Payments' }))
    await user.click(await screen.findByRole('checkbox', { name: 'Select all rows shown' }))
    await user.click(screen.getByRole('button', { name: 'Confirm payments (1)' }))
    expect(await screen.findByText('Done: 1')).toBeInTheDocument()
    expect(asked).toHaveBeenCalledTimes(1)
    expect(sent().map((c) => c.path)).toEqual(['/payments/1/confirm'])
  })
})

describe('the steps of an order', () => {
  const steps = () => screen.getAllByRole('listitem').map((x) => x.querySelector('.block')!.textContent)
  const at = '2026-10-06T08:00:00Z'

  it('marks the step it is in and names the road by the last thing the driver did', () => {
    render(<OrderSteps order={order(1, 'picked_up', { history: [{ status: 'placed', at }, { status: 'handed_over', at }, { status: 'picked_up', at }] })} />)
    expect(steps()).toEqual(['placed', 'preparing', 'ready', 'picked up by driver', 'delivered'])
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('picked up by driver')
  })

  it('keeps the name of what the driver really did once the order is delivered', () => {
    render(<OrderSteps order={order(1, 'delivered', { history: [{ status: 'picked_up', at }, { status: 'delivered', at }] })} />)
    expect(steps()[3]).toBe('picked up by driver')
  })

  it('ends with the cancelled step after the steps that were really reached', () => {
    render(<OrderSteps order={order(1, 'cancelled', { history: [{ status: 'placed', at }, { status: 'preparing', at }, { status: 'cancelled', at }] })} />)
    expect(steps()).toEqual(['placed', 'preparing', 'cancelled'])
    expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('cancelled')
  })
})

it('says so when a customer file is opened without permission', async () => {
  window.history.replaceState(null, '', `/#/customer/${customerId}`)
  open(['orders.read'])
  expect(await screen.findByText('You do not have access to this part')).toBeInTheDocument()
})
