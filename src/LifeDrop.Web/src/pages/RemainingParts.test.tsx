import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Customer, KpiRow, Me, Order, RouteHistory } from '../api/admin.ts'
import { Field } from '../components/Field.tsx'
import { OrderRelated } from '../components/OrderRelated.tsx'
import { customersOf } from '../components/PlaceMap.tsx'
import { RolesPanel } from '../components/RolesPanel.tsx'
import { routeSheet } from '../components/routeSheet.ts'
import { TeamCompare } from '../components/TeamCompare.tsx'
import { rankTeam, teamMeasures } from '../components/teamCompare.ts'
import { routeView } from './routeShifts.ts'

vi.mock('../components/mapStyle.ts', () => ({ loadMapLibre: () => new Promise(() => {}), mapStyle: () => ({}) }))

describe('the problem of a field stands under the field', () => {
  const form = (send = vi.fn()) => {
    render(
      <form onSubmit={(e) => { e.preventDefault(); send() }}>
        <Field><input aria-label="Name" required /></Field>
        <Field><input aria-label="Mail" type="email" /></Field>
        <button type="button">Close</button><button>Save</button>
      </form>,
    )
    return send
  }
  it('says it after leaving the field and takes it back when it is filled', async () => {
    const user = userEvent.setup()
    form()
    await user.click(screen.getByLabelText('Name'))
    await user.click(screen.getByLabelText('Mail'))
    expect(screen.getByRole('alert')).toHaveTextContent('Fill in this field.')
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Fill in this field.')
    await user.type(screen.getByLabelText('Name'), 'x')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
  it('stays quiet on the way to a button, and stops the form at the first wrong field', async () => {
    const user = userEvent.setup()
    const send = form()
    await user.click(screen.getByLabelText('Name'))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Mail'), 'no-mail')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['Fill in this field.', 'Write a full e-mail address.'])
    expect(screen.getByLabelText('Name')).toHaveFocus()
    expect(send).not.toHaveBeenCalled()
  })
})

describe('the customers of a place', () => {
  it('reads every page of the place', async () => {
    const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${from + i}` }) as Customer)
    const customers = vi.fn().mockResolvedValueOnce(page(0, 100)).mockResolvedValueOnce(page(100, 3))
    const found = await customersOf({ customers } as unknown as AdminApi, 'p1')
    expect(found.ids.size).toBe(103)
    expect(found.more).toBe(false)
    expect(customers).toHaveBeenLastCalledWith({ id: 'c99' }, false, '', { placeId: 'p1' })
  })
  it('stops at a limit and says so', async () => {
    let n = 0
    const customers = vi.fn(() => Promise.resolve(Array.from({ length: 100 }, () => ({ id: `c${n++}` }))))
    const found = await customersOf({ customers } as unknown as AdminApi, 'p1')
    expect([found.ids.size, found.more, customers.mock.calls.length]).toEqual([1000, true, 10])
  })
})

const order = { id: 'o1', number: 'O-1', customerId: 'c', invoiceNumber: 10001, invoiceYear: 2026, paymentStatus: 'partial', total: 500, currency: 'IQD', items: [], delivery: null } as unknown as Order
describe('the documents of an order', () => {
  it('shows only the payments and returns of this order', async () => {
    const admin = {
      customerPayments: () => Promise.resolve([{ id: 'a', number: 'PAY-1', orderId: 'o1', amount: 200, currency: 'IQD', status: 'confirmed' }, { id: 'b', number: 'PAY-2', orderId: 'o9', amount: 1, currency: 'IQD', status: 'confirmed' }]),
      returns: vi.fn().mockResolvedValue([{ id: 'r', number: 'RET-1', orderId: 'o1', total: 50, currency: 'IQD', status: 'approved' }, { id: 's', number: 'RET-2', orderId: null, total: 1, currency: 'IQD', status: 'approved' }]),
    } as unknown as AdminApi
    render(<OrderRelated admin={admin} me={{ permissions: ['payments.read', 'returns.read'] } as Me} order={order} />)
    expect(await screen.findByText('PAY-1')).toBeInTheDocument()
    expect(screen.getByText('RET-1')).toBeInTheDocument()
    expect(screen.getByText('10001 / 2026')).toBeInTheDocument()
    expect(screen.queryByText(/PAY-2|RET-2/)).not.toBeInTheDocument()
    expect(admin.returns).toHaveBeenCalledWith('', 'c')
    expect(screen.getByText('This customer has no position yet.')).toBeInTheDocument()
  })
  it('does not ask for what the user may not read', async () => {
    const admin = { customerPayments: vi.fn(), returns: vi.fn() }
    render(<OrderRelated admin={admin as unknown as AdminApi} me={{ permissions: ['orders.read'] } as Me} order={{ ...order, invoiceNumber: null }} />)
    expect(await screen.findByText(/^No invoice, payment or return/)).toBeInTheDocument()
    expect(admin.customerPayments).not.toHaveBeenCalled()
    expect(admin.returns).not.toHaveBeenCalled()
  })
})

const row = (id: string, orders: number, netSales: { currency: string; total: number }[]) => ({ userId: id, email: `${id}@t1`, teamName: null, counts: { orders, netSales, orderTotals: [], visitsPlanned: 9, visitsCompleted: 8, ordersDelivered: 1, approvedNewCustomers: 0 }, rates: {} }) as unknown as KpiRow
describe('comparing the visitors', () => {
  const users = [row('a', 5, [{ currency: 'IQD', total: 100 }]), row('b', 5, [{ currency: 'USD', total: 900 }]), row('c', 7, [{ currency: 'IQD', total: 300 }])]
  it('never puts two currencies on one scale, and gives the same value the same place', () => {
    const measures = teamMeasures(users)
    expect(rankTeam(users, measures.find((m) => m.currency === 'IQD')!).map((r) => [r.userId, r.value])).toEqual([['c', 300], ['a', 100], ['b', 0]])
    expect(rankTeam(users, measures.find((m) => m.label === 'web.reports.orders')!).map((r) => [r.userId, r.rank])).toEqual([['c', 1], ['a', 2], ['b', 2]])
  })
  it('ranks by the chosen measure', async () => {
    render(<TeamCompare users={users} total={users[0]!} />)
    const first = () => within(within(screen.getByRole('article', { name: 'Compare the visitors' })).getAllByRole('listitem')[0]!)
    expect(first().getByText('c@t1')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Measure'), 'net-USD')
    expect(first().getByText('b@t1')).toBeInTheDocument()
  })
})

describe('the paper of a route', () => {
  it('puts stops and visits in time order and draws the way without the fake positions, north up', () => {
    const p = (m: number, latitude: number, longitude: number, isMocked = false) => ({ capturedAt: `2026-12-28T08:${m}:00Z`, latitude, longitude, isMocked, accuracyMeters: 5 })
    const route = {
      userId: 'u', email: 'rep@t1', date: '2026-12-28', truncated: false, shifts: [], points: [p(10, 36.1, 44.0), p(20, 40, 50, true), p(30, 36.2, 44.1)],
      stops: [{ from: '2026-12-28T08:20:00Z', to: '2026-12-28T08:29:00Z', seconds: 540, latitude: 36.15, longitude: 44.05, customerName: 'Shifa' }],
      events: [{ kind: 'check_in', accepted: true, capturedAt: '2026-12-28T08:15:00Z', customerName: 'Shifa', latitude: 36.15, longitude: 44.05 }],
    } as unknown as RouteHistory
    const sheet = routeSheet(route, routeView(route, ''))
    expect(sheet.rows.map((r) => r[0])).toEqual(['11:15', '11:20 – 11:29'])   // Iraq time
    const [from, to] = sheet.drawing!.lines[0]!.points
    expect(sheet.drawing!.lines[0]!.points).toHaveLength(2)
    expect(to![0]).toBeGreaterThan(from![0])
    expect(to![1]).toBeLessThan(from![1])
  })
})

describe('the permissions of the roles beside each other', () => {
  it('marks what each role has', async () => {
    const admin = { roles: () => Promise.resolve([{ id: '1', name: 'Rep', dataScope: 'own', permissions: ['orders.read'] }, { id: '2', name: 'Boss', dataScope: 'tenant', permissions: [] }]), permissions: () => Promise.resolve([{ key: 'orders.read', group: 'orders' }]) }
    render(<RolesPanel admin={admin as unknown as AdminApi} />)
    await screen.findByText('Rep')
    await userEvent.click(screen.getByRole('button', { name: 'Compare permissions' }))
    await waitFor(() => expect(within(screen.getByRole('row', { name: /orders.read/ })).getAllByRole('img').map((i) => i.getAttribute('aria-label'))).toEqual(['Has it', 'Does not have it']))
  })
})
