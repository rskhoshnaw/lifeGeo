import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, CustomerReturn, Me, Order } from '../api/admin.ts'
import { OrdersPage } from './OrdersPage.tsx'
import { UsersPage } from './UsersPage.tsx'
import { ReturnsPage, valueOf } from './ReturnsPage.tsx'

const me = { id: 'm', email: 'm@t1', roles: ['SalesManager'], permissions: ['orders.read', 'returns.read'] } as Me
const line = { lineNo: 1, productId: 'p', productCode: 'P-1', productName: 'Sample', unit: 'box', quantity: 2, listPrice: 50, unitPrice: 50, lineTotal: 100, discounts: [] }
const order = (n: number, more: Partial<Order> = {}) => ({
  id: `o${n}`, number: `O-${n}`, customerId: 'c', customerCode: 'C-1', customerName: 'Shifa', warehouseName: 'Main', createdBy: 'x', createdByEmail: 'rep@t1', status: 'placed', currency: 'IQD', total: 100 * n, createdAt: '2026-12-20T08:00:00Z', items: [], ...more,
}) as unknown as Order
const counts = { total: 73, statuses: [{ status: 'placed', count: 12 }, { status: 'delivered', count: 61 }], sellers: [{ id: 'u1', email: 'rep@t1', count: 73 }], drivers: [{ id: 'd1', email: 'dr@t1', count: 61 }] }
const all = { customerId: undefined, q: '', sellerId: '', driverId: '', payment: '', from: '', to: '' }

describe('the list of orders', () => {
  it('asks the server for every filter and for the counts of all orders, and reads the next page of the same question', async () => {
    const page = Array.from({ length: 50 }, (_, i) => order(i + 1))
    const orders = vi.fn((before?: Order) => Promise.resolve(before ? [order(51)] : page))
    const orderCounts = vi.fn().mockResolvedValue(counts)
    const user = userEvent.setup()
    render(<OrdersPage admin={{ orders, orderCounts, savedViews: async () => [], orderDrafts: async () => [] } as unknown as AdminApi} me={me} />)
    await screen.findByText('O-1')
    expect(screen.getByRole('tab', { name: /^All/ })).toHaveTextContent('73')        // not the 50 that are loaded
    expect(screen.getByRole('tab', { name: /^Ready/ })).toHaveTextContent('0')
    await user.click(screen.getByRole('tab', { name: /^Delivered/ }))
    await waitFor(() => expect(orders).toHaveBeenLastCalledWith(undefined, { ...all, status: 'delivered' }))
    await user.type(await screen.findByRole('searchbox', { name: /^Search number/ }), ' O-51 ')
    await waitFor(() => expect(orders).toHaveBeenLastCalledWith(undefined, { ...all, q: 'O-51', status: 'delivered' }))
    await user.click(screen.getByRole('button', { name: 'More filters' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Order by' }), 'rep@t1')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Driver' }), 'dr@t1')
    const asked = { ...all, q: 'O-51', sellerId: 'u1', driverId: 'd1' }
    await waitFor(() => expect(orders).toHaveBeenLastCalledWith(undefined, { ...asked, status: 'delivered' }))
    expect(orderCounts).toHaveBeenLastCalledWith(asked)
    await user.click(await screen.findByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('O-51')).toBeInTheDocument()
    expect(orders).toHaveBeenLastCalledWith(page[49], { ...asked, status: 'delivered' })
  })

  it('prints the invoices of the ticked orders, one page each, and takes the copy away afterwards', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const api = { documentTemplates: () => Promise.resolve({ templates: [], mayChange: false }), documentChecks: () => Promise.resolve([]), orderCounts: vi.fn().mockResolvedValue(counts), orders: vi.fn().mockResolvedValue([order(1), order(2), order(3)]), order: (id: string) => Promise.resolve(order(Number(id.slice(1)), { items: [line] as unknown as Order['items'] })), companyCard: () => Promise.resolve({ name: 'Sample Co' }), savedViews: async () => [], orderDrafts: async () => [] }
    const user = userEvent.setup()
    render(<OrdersPage admin={api as unknown as AdminApi} me={me} company="T1" />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select O-1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select O-3' }))
    await user.click(screen.getByRole('button', { name: 'Print 2 invoices' }))
    const dialog = screen.getByRole('dialog')
    expect(await within(dialog).findAllByText('Sample Co')).toHaveLength(2)
    await user.click(within(dialog).getByRole('button', { name: /^Print/ }))
    expect(print).toHaveBeenCalledTimes(1)
    expect(document.querySelectorAll('#print-copy .a4-sheet')).toHaveLength(2)
    window.dispatchEvent(new Event('afterprint'))
    expect(document.querySelector('#print-copy')).toBeNull()
    print.mockRestore()
  })
})

describe('the figures of the returns page', () => {
  it('never adds two currencies and keeps the reasons apart', () => {
    const row = (reason: string, value: number, currency = 'IQD') => ({ productId: 'p', productCode: 'P', productName: 'P', unit: 'box', reason, quantity: 1, value, currency })
    expect(valueOf([row('damaged', 5), row('damaged', 7), row('damaged', 3, 'USD'), row('expired', 90)], (r) => r === 'damaged')).toEqual([{ currency: 'IQD', total: 12 }, { currency: 'USD', total: 3 }])
  })
  it('offers the credit note for an approved return only', async () => {
    const r = (id: string, status: string) => ({ id, number: id, customerCode: 'C', customerName: 'Shifa', status, currency: 'IQD', total: 1, createdBy: 'x', createdAt: '2026-12-20T08:00:00Z', items: [] }) as unknown as CustomerReturn
    render(<ReturnsPage admin={{ returns: vi.fn().mockResolvedValue([r('R-1', 'approved'), r('R-2', 'requested')]), damagedGoods: vi.fn().mockResolvedValue([]) } as unknown as AdminApi} me={me} />)
    expect(await screen.findByRole('button', { name: /R-1$/, description: '' , expanded: false })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Print / save as PDF R-1' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Print / save as PDF R-2' })).not.toBeInTheDocument()
  })
})

describe('the list of users', () => {
  it('finds a person by text and role together', async () => {
    const person = (email: string, role: string, teamName: string) => ({ id: email, email, roles: [role], teamId: 't', teamName, activeSessions: 0, isActive: true, city: null, phone: null, phoneType: null })
    const user = userEvent.setup()
    render(<UsersPage admin={{ users: vi.fn().mockResolvedValue([person('a@t1', 'Driver', 'North'), person('b@t1', 'SalesRep', 'North'), person('c@t1', 'Driver', 'South')]) } as unknown as AdminApi} me={me} />)
    await screen.findByText('a@t1')
    await user.type(screen.getByRole('searchbox', { name: 'Search name, team, city or phone' }), 'north')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Filter by role' }), 'Driver')
    expect(screen.getByText('a@t1')).toBeInTheDocument()
    expect(screen.queryByText('b@t1')).not.toBeInTheDocument()
    expect(screen.queryByText('c@t1')).not.toBeInTheDocument()
  })
})
