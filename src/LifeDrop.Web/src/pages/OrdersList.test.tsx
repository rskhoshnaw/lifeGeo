import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, CustomerReturn, Me, Order } from '../api/admin.ts'
import { filterOrders, OrdersPage } from './OrdersPage.tsx'
import { UsersPage } from './UsersPage.tsx'
import { ReturnsPage, valueOf } from './ReturnsPage.tsx'

const me = { id: 'm', email: 'm@t1', roles: ['SalesManager'], permissions: ['orders.read', 'returns.read'] } as Me
const line = { lineNo: 1, productId: 'p', productCode: 'P-1', productName: 'Sample', unit: 'box', quantity: 2, listPrice: 50, unitPrice: 50, lineTotal: 100, discounts: [] }
const order = (n: number, more: Partial<Order> = {}) => ({
  id: `o${n}`, number: `O-${n}`, customerId: 'c', customerCode: 'C-1', customerName: 'Shifa', warehouseName: 'Main', createdBy: 'x', createdByEmail: 'rep@t1', status: 'placed', currency: 'IQD', total: 100 * n, createdAt: '2026-12-20T08:00:00Z', items: [], ...more,
}) as unknown as Order
const none = { text: '', seller: '', driver: '', payment: '', from: '', to: '' }

describe('the list of orders', () => {
  it('filters the loaded rows by person, payment and the day in Iraq', () => {
    const rows = [order(1, { createdAt: '2026-12-20T22:30:00Z' }), order(2, { driverEmail: 'dr@t1', invoiceNumber: 5, paymentStatus: 'unpaid' }), order(3, { paymentStatus: 'unpaid', invoiceNumber: null, createdByEmail: 'other@t1' })]
    const found = (f: object) => filterOrders(rows, { ...none, ...f }).map((o) => o.number)
    expect(found({ from: '2026-12-21' })).toEqual(['O-1'])          // 01:30 of the next day in Iraq
    expect(found({ to: '2026-12-20' })).toEqual(['O-2', 'O-3'])
    expect(found({ payment: 'unpaid' })).toEqual(['O-2'])            // without an invoice nothing is owed yet
    expect(found({ driver: 'dr@t1' })).toEqual(['O-2'])
    expect(found({ seller: 'other@t1' })).toEqual(['O-3'])
    expect(found({ text: ' o-3 ' })).toEqual(['O-3'])
  })

  it('asks the server for a status, says that the other filters see only the loaded rows, and reads the next page of the same status', async () => {
    const page = Array.from({ length: 50 }, (_, i) => order(i + 1))
    const orders = vi.fn().mockResolvedValueOnce(page).mockResolvedValueOnce(page).mockResolvedValue([order(51)])
    const user = userEvent.setup()
    render(<OrdersPage admin={{ orders } as unknown as AdminApi} me={me} />)
    await screen.findByText('O-1')
    await user.click(screen.getByRole('tab', { name: 'Delivered' }))
    await waitFor(() => expect(orders).toHaveBeenLastCalledWith(undefined, { status: 'delivered', customerId: undefined }))
    await user.type(await screen.findByRole('searchbox', { name: /^Search number/ }), 'O-51')
    expect(screen.getByText(/look only in the 50 orders loaded here/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('O-51')).toBeInTheDocument()
    expect(orders).toHaveBeenLastCalledWith(page[49], { status: 'delivered', customerId: undefined })
    expect(screen.queryByText(/loaded here/)).not.toBeInTheDocument()   // everything is here now
  })

  it('prints the invoices of the ticked orders, one page each, and takes the copy away afterwards', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const api = { orders: vi.fn().mockResolvedValue([order(1), order(2), order(3)]), order: (id: string) => Promise.resolve(order(Number(id.slice(1)), { items: [line] as unknown as Order['items'] })), companyCard: () => Promise.resolve({ name: 'Sample Co' }) }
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
