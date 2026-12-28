import { fireEvent, act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, iraqToday, type AdminApi, type Me } from '../api/admin.ts'
import { HomePage } from './HomePage.tsx'
import { liveRefreshMs } from './DashboardPage.tsx'

// WebGL is not available in jsdom
vi.mock('../components/LiveMapView.tsx', () => ({
  LiveMapView: ({ entries, focus }: { entries: { userId: string }[]; focus: { userId: string } | null }) => <p aria-label="Map">{entries.length} on the map, focus {focus?.userId ?? 'none'}</p>,
}))
const person = (userId: string, isLive: boolean, precise = true) => ({ userId, email: `${userId}@t1`, teamName: null, shiftStartedAt: '2026-12-28T05:00:00Z', lastUpdateAt: '2026-12-28T08:00:00Z', isLive, precise, latitude: precise ? 36.2 : null, longitude: precise ? 44 : null, accuracyMeters: null, isMocked: false, lastCustomerName: null, lastVisitAt: null })

const counts = { visitsPlanned: 10, visitsCompleted: 6, visitsFailed: 0, delayBase: 0, delayedVisits: 0, newCustomers: 0, approvedNewCustomers: 0, orders: 9, ordersDelivered: 5, ordersDeliveryFailed: 1,
  orderTotals: [{ currency: 'IQD', total: 1200 }], followUpBase: 0, followUpsOverdue: 0, paymentsConfirmed: [{ currency: 'IQD', total: 300 }], paymentsWaiting: [{ currency: 'IQD', total: 200 }], returnsApproved: 2 }
const report = { total: { counts, rates: { visitCompletion: 60 } }, users: [], alerts: [] }
const me = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as unknown as Me

function show(who: Me, pages: string[], over: Record<string, unknown> = {}) {
  const calls: string[] = []
  const admin = {
    kpis: async (from: string, to: string) => { calls.push(`kpis ${from} ${to}`); return report },
    dailyCash: async () => [{ day: iraqToday(), currency: 'IQD', cashSales: 400, creditSales: 500, received: 100, paidOut: 0 }],
    exportOrders: async () => 'status,currency,discount_percent,product_code,product,unit,quantity,line_total\nplaced,IQD,0,A,Saline,pcs,10,1000',
    liveMap: async () => [person('b', false), person('a', true), person('c', false)],
    warehouseStock: async () => [{ productCode: 'A', counted: true, minStock: 5, quantity: 3 }, { productCode: 'B', counted: true, minStock: 5, quantity: 50 }],
    expiringBatches: async () => [{ daysLeft: -2 }, { daysLeft: 9 }],
    payments: async () => [{ id: 'p1', number: 'PAY-1', customerName: 'Shifa', amount: 200, currency: 'IQD' }],
    returns: async () => [{ id: 'r1', number: 'RET-1', customerName: 'Hayat', total: 50, currency: 'IQD' }],
    customerApprovals: async () => [],
    confirmPayment: async (id: string) => { calls.push(`confirm ${id}`) },
    productPhotoUrl: (k: string) => k,
    ...over,
  } as unknown as AdminApi
  const onOpen = vi.fn()
  render(<HomePage account={{ email: 'm@t1', tenantCode: 'T1' } as never} admin={admin} me={who} shortcuts={pages.map((id) => ({ id, label: id }))} onOpen={onOpen} />)
  return { calls, onOpen, user: userEvent.setup() }
}
const all = ['orders', 'payments', 'returns', 'warehouses', 'map', 'reports', 'customers']

describe('dashboard (plan step 5.144)', () => {
  it('shows the real numbers of the period', async () => {
    const { calls } = show(me('reports.read', 'payments.manage'), all)
    const sales = await screen.findByRole('button', { name: /^Sales \(orders\).*1,200/ })
    expect(sales).toHaveTextContent('Yesterday: \u20661,200 IQD\u2069')
    expect(screen.getByRole('button', { name: /^Orders/ })).toHaveTextContent('93 still open5 delivered')
    expect(screen.getByRole('button', { name: /^Field team live/ })).toHaveTextContent('1 / 3')
    expect(screen.getByRole('button', { name: /^Money received/ })).toHaveTextContent('500 IQDNot confirmed yet: \u2066200 IQD\u2069')
    expect(screen.getByRole('button', { name: /^Stock alerts/ })).toHaveTextContent('21 low stock1 expired batches')
    expect(within(await screen.findByRole('article', { name: 'Best-selling products' })).getByText('Saline')).toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: /last 7 days/ })).getByRole('cell', { name: '900' , hidden: true })).toBeInTheDocument()
    expect(calls).toContain(`kpis ${iraqToday()} ${iraqToday()}`)
  })

  it('asks for the chosen period', async () => {
    const { calls, user } = show(me('reports.read'), all)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Period' }), 'month')
    await screen.findByText('vs the period before')
    expect(calls).toContain(`kpis ${iraqToday().slice(0, 7)}-01 ${iraqToday()}`)
  })

  it('approves a payment only after the confirmation, and sends a return to its page', async () => {
    const { calls, onOpen, user } = show(me('reports.read', 'payments.manage', 'returns.approve'), all)
    await user.click(await screen.findByRole('button', { name: /^Approve: PAY-1/ }))
    expect(calls).not.toContain('confirm p1')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }))
    expect(calls).toContain('confirm p1')
    await user.click(screen.getByRole('button', { name: /^Review: RET-1/ }))
    expect(onOpen).toHaveBeenCalledWith('returns')
  })

  it('leaves out what the user may not see, and one failing part does not take the others down', async () => {
    show(me('reports.read'), ['orders', 'reports'], { dailyCash: async () => { throw new ApiError(403, 'FORBIDDEN') } })
    expect(await screen.findByText('Saline')).toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: /last 7 days/ })).getByRole('alert')).toBeInTheDocument()
    for (const hidden of [/^Stock alerts/, /^Money received/, /^Field team live/, /New order/]) expect(screen.queryByRole('button', { name: hidden })).not.toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Waiting for approval' })).not.toBeInTheDocument()
  })

  it('does not offer an approval to somebody who may only look at the page', async () => {
    show(me('reports.read'), all)
    expect(await screen.findByText('Saline')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Approve|Review):/ })).not.toBeInTheDocument()
  })

  it('gives a user without reports the approvals and the shortcuts', async () => {
    show(me('payments.manage'), ['payments'])
    expect(await screen.findByRole('button', { name: /^Approve: PAY-1/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'payments' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Period' })).not.toBeInTheDocument()
  })

  it('shows the live map: the live people first, a name finds that person, the button opens the full page', async () => {
    const { onOpen, user } = show(me('reports.read'), all)
    const panel = within(await screen.findByRole('article', { name: 'Live map' }))
    expect(await panel.findByLabelText('Map')).toHaveTextContent('3 on the map, focus none')
    expect(panel.getAllByRole('listitem').map((x) => x.textContent!.slice(0, 4))).toEqual(['a@t1', 'b@t1', 'c@t1'])
    await user.click(panel.getByRole('button', { name: /^b@t1/ }))
    expect(panel.getByLabelText('Map')).toHaveTextContent('focus b')
    await user.click(panel.getByRole('button', { name: 'Open the live map' }))
    expect(onOpen).toHaveBeenCalledWith('map')
    onOpen.mockClear()
    fireEvent.pointerDown(panel.getByLabelText('Map'), { clientX: 10, clientY: 10 })   // the map was dragged, not clicked
    fireEvent.click(panel.getByLabelText('Map'), { clientX: 80, clientY: 10 })
    expect(onOpen).not.toHaveBeenCalled()
    await user.click(panel.getByLabelText('Map'))
    expect(onOpen).toHaveBeenCalledWith('map')
  })

  it('puts the live map in the first row, above the figures and the charts', async () => {
    show(me('reports.read', 'payments.manage'), all)
    const map = await screen.findByRole('article', { name: 'Live map' })
    const others = [screen.getByRole('button', { name: /^Sales \(orders\)/ }), screen.getByRole('article', { name: /last 7 days/ }), screen.getByRole('article', { name: 'Best-selling products' })]
    for (const other of others) expect(map.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows only the status when the server sends no positions, and no map at all without the page', async () => {
    show(me('reports.read'), all, { liveMap: async () => [person('a', true, false)] })
    const panel = within(await screen.findByRole('article', { name: 'Live map' }))
    expect(await panel.findByText('Positions are not shown for your role; status only.')).toBeInTheDocument()
    expect(panel.queryByLabelText('Map')).toBeNull()
    expect(panel.queryByRole('button', { name: /a@t1/ })).toBeNull()
    cleanup()
    const liveMap = vi.fn(async () => [])
    show(me('reports.read'), all.filter((x) => x !== 'map'), { liveMap })
    expect(await screen.findByText('Saline')).toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Live map' })).toBeNull()
    expect(liveMap).not.toHaveBeenCalled()
  })

  it('reads the positions again every 30 seconds', async () => {
    vi.useFakeTimers()
    try {
      const liveMap = vi.fn(async () => [person('a', true)])
      show(me('reports.read'), all, { liveMap })
      await act(() => vi.advanceTimersByTimeAsync(10))
      expect(liveMap).toHaveBeenCalledTimes(1)
      await act(() => vi.advanceTimersByTimeAsync(liveRefreshMs))
      expect(liveMap).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
