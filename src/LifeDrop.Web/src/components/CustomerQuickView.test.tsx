import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CustomerQuickView, type CustomerPanel } from './CustomerQuickView.tsx'
import type { AdminApi, Customer, MapCustomer } from '../api/admin.ts'

// WebGL is not available in jsdom; the map is replaced by its position and a button that "clicks" the map at a fixed spot.
vi.mock('./CustomerLocationMap.tsx', () => ({
  CustomerLocationMap: ({ position, canMove, onPick }: { position: { latitude: number; longitude: number } | null; canMove: boolean; onPick: (a: number, b: number) => void }) => (
    <div>
      <p aria-label="Marker">{position ? `${position.latitude},${position.longitude}` : 'no marker'}</p>
      {canMove && <button onClick={() => onPick(36.2, 44.1)}>click map</button>}
    </div>
  ),
}))

const customer = {
  id: 'c1', type: 'Pharmacy', code: 'C-1', name: 'Shifa Pharmacy', status: 'Active', createdAt: '2026-10-01T00:00:00Z', regionId: null, approvalStatus: 'approved',
  phone: '0750 000 0000', address: 'Near the bridge', placeId: null, placePath: [{ id: 'p1', kind: 'city', name: 'Erbil' }], priority: 'normal',
} as unknown as Customer

function fake(map: MapCustomer[]) {
  const setCustomerLocation = vi.fn(async () => {})
  const admin = { mapCustomers: vi.fn(async () => map), setCustomerLocation,
    customerBalance: vi.fn(async () => ({ customerId: 'c1', items: [{ currency: 'IQD', balance: -500 }] })),
    customerHistory: vi.fn(async () => ({ visits: [], orders: [1, 2, 3, 4].map((n) => ({ id: `o${n}`, number: `O-${n}`, createdAt: `2026-11-0${n}T08:00:00Z`, status: 'delivered', currency: 'IQD', total: n * 1000, pricesHidden: false, createdByEmail: null, lines: [] })) })),
    customerPayments: vi.fn(async () => { throw new Error('403') }),
  } as unknown as AdminApi
  return { admin, setCustomerLocation }
}
const located: MapCustomer = { id: 'c1', code: 'C-1', name: 'Shifa Pharmacy', type: 'Pharmacy', latitude: 36.19, longitude: 44.01, geofenceRadiusMeters: 20 }
const props = { customer, fileHref: '#/customer/c1', actions: ['edit', 'order'] as CustomerPanel[], onAction: () => {}, onClose: () => {} }

describe('customer quick view', () => {
  it('shows the details and the saved position', async () => {
    const { admin } = fake([located])
    render(<CustomerQuickView admin={admin} canMove={false} {...props} />)
    expect(screen.getByText('Near the bridge')).toBeInTheDocument()
    expect(screen.getByText('Erbil')).toBeInTheDocument()
    expect(await screen.findByText('36.19,44.01')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'click map' })).not.toBeInTheDocument()   // cannot move: no choosing on the map
  })

  it('says so when the customer has no position', async () => {
    const { admin } = fake([])
    render(<CustomerQuickView admin={admin} canMove={false} {...props} />)
    expect(await screen.findByText('This customer has no position yet.')).toBeInTheDocument()
  })

  it('saves a position chosen on the map, only after Save position', async () => {
    const { admin, setCustomerLocation } = fake([located])
    render(<CustomerQuickView admin={admin} canMove {...props} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'click map' }))
    expect(screen.getByLabelText('Marker')).toHaveTextContent('36.2,44.1')
    expect(setCustomerLocation).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Save position' }))
    await waitFor(() => expect(setCustomerLocation).toHaveBeenCalledWith('c1', 36.2, 44.1))
    expect(await screen.findByText('Position saved.')).toBeInTheDocument()
  })

  it('shows the balance with its meaning, the last three orders, and says so when a part is refused', async () => {
    render(<CustomerQuickView admin={fake([located]).admin} canMove={false} {...props} />)
    expect(await screen.findByText('in credit')).toBeInTheDocument()          // minus: the company owes the customer
    expect(await screen.findByText('O-4')).toBeInTheDocument()
    expect(screen.queryByText('O-1')).toBeNull()                              // the oldest of the four
    expect(await screen.findByText('You cannot see this part.')).toBeInTheDocument()   // the payments
  })

  it('has only the buttons it was given, and each reports its action', async () => {
    const onAction = vi.fn()
    render(<CustomerQuickView admin={fake([located]).admin} canMove={false} {...props} onAction={onAction} />)
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Edit' }))
    expect(onAction).toHaveBeenCalledWith('edit')
  })
})
