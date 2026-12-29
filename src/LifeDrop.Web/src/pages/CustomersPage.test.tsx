import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CustomersPage } from './CustomersPage.tsx'
import type { AdminApi, Customer, Me } from '../api/admin.ts'

vi.mock('../components/CustomerLocationMap.tsx', () => ({ CustomerLocationMap: () => <div /> }))

const customer = { id: 'c1', type: 'Pharmacy', code: 'P-1', name: 'Shifa Pharmacy', status: 'Active', createdAt: '2026-10-01T00:00:00Z', regionId: null, approvalStatus: 'approved', phone: '0750', address: null, placeId: null, placePath: null, priority: 'normal' } as unknown as Customer
const who = (...permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: ['X'], permissions }) as Me
const segment = (id: string, s: string) => ({ id, code: id, name: id, city: null, segment: s, orders: s === 'none' ? 0 : 3, lastOrderAt: null, priority: 'normal', suggestedPriority: 'normal' })

function fake(over: Record<string, unknown> = {}) {
  return {
    customers: vi.fn(async () => [customer]), customer: vi.fn(async () => ({ ...customer, id: 'new', code: 'N-1', name: 'New Pharmacy' })), customerApprovals: vi.fn(async () => []), users: vi.fn(async () => []), places: vi.fn(async () => []), provinces: vi.fn(async () => []), mapCustomers: vi.fn(async () => []),
    customerSegments: vi.fn(async () => [segment('a', 'A'), segment('b', 'C'), segment('c', 'none'), segment('d', 'none')]), lapsedCustomers: vi.fn(async () => []), createCustomer: vi.fn(async () => 'new'), whatsAppConsent: vi.fn(async () => ({ optIn: false, at: null })),
    savedViews: vi.fn(async () => []), customerFigures: vi.fn(async () => []), ...over,
  }
}
const show = (admin: ReturnType<typeof fake>, me: Me, props = {}) => render(<CustomersPage admin={admin as unknown as AdminApi} me={me} {...props} />)

describe('customers page', () => {
  it('adds a customer in a pop-up and opens the edit page of the new one', async () => {
    const admin = fake()
    const user = userEvent.setup()
    show(admin, who('customers.read', 'customers.write'))
    await user.click(await screen.findByRole('button', { name: 'Add customer' }))
    expect(screen.getByRole('button', { name: 'Create customer' })).toBeDisabled()
    await user.type(screen.getByRole('textbox', { name: 'Name' }), ' New Pharmacy ')
    await user.type(screen.getByRole('textbox', { name: 'Code' }), 'N-1')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(admin.createCustomer).toHaveBeenCalledWith({ type: 'Pharmacy', code: 'N-1', name: 'New Pharmacy' }))
    expect(await screen.findByRole('heading', { name: /N-1 · New Pharmacy/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the pop-up open with the reason when the code is taken', async () => {
    const admin = fake({ createCustomer: vi.fn(async () => { throw new Error('DuplicateCode') }) })
    const user = userEvent.setup()
    show(admin, who('customers.read', 'customers.write'))
    await user.click(await screen.findByRole('button', { name: 'Add customer' }))
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'X')
    await user.type(screen.getByRole('textbox', { name: 'Code' }), 'P-1')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Code' })).toHaveValue('P-1')
  })

  it('shows a reader neither the writing buttons nor the order numbers', async () => {
    const admin = fake()
    show(admin, who('customers.read'))
    expect(await screen.findByText('Shifa Pharmacy')).toBeInTheDocument()
    for (const name of ['Add customer', 'Import doctors', 'Edit P-1', 'Archive P-1', 'Owner and priority']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(admin.customerSegments).not.toHaveBeenCalled()   // needs orders.read: not even asked
    expect(admin.customerApprovals).not.toHaveBeenCalled()
  })

  it('counts from the classes, and a number opens its view while the search stays', async () => {
    const user = userEvent.setup()
    show(fake(), who('customers.read', 'orders.read'))
    expect(await screen.findByRole('button', { name: /Approved customers.*4/ })).toBeInTheDocument()
    const ordered = screen.getByRole('button', { name: /Ordered in 180 days.*2.*50%/ })
    await user.type(screen.getByRole('textbox', { name: /^Search/ }), 'sh')
    await user.click(ordered)
    expect(screen.getByRole('tab', { name: 'Classes A / B / C' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: 'All customers' }))
    expect(screen.getByRole('textbox', { name: /^Search/ })).toHaveValue('sh')
  })

  it('leads to the map and marketing only when the reader has those pages', async () => {
    const onOpen = vi.fn()
    const user = userEvent.setup()
    show(fake(), who('customers.read'), { pages: ['customers', 'map'], onOpen })
    await user.click(await screen.findByRole('button', { name: 'Live map' }))
    expect(onOpen).toHaveBeenCalledWith('map')
    expect(screen.queryByRole('button', { name: 'Marketing' })).toBeNull()
  })
})
