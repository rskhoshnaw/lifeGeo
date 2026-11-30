import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError, type AdminApi } from '../api/admin.ts'
import { OrdersExport } from './OrdersExport.tsx'

const saved = vi.hoisted(() => vi.fn())
vi.mock('./download.ts', () => ({ downloadText: saved }))

const admin = (exportOrders = vi.fn().mockResolvedValue('number\n1\n')) =>
  ({
    exportOrders,
    warehouses: vi.fn().mockResolvedValue([{ id: 'w1', name: 'Erbil warehouse' }]),
    users: vi.fn().mockResolvedValue([{ id: 'u1', email: 'rep@t1', roles: ['SalesRep'] }, { id: 'd1', email: 'driver@t1', roles: ['Driver'] }]),
    products: vi.fn().mockResolvedValue([{ id: 'p1', code: 'P1', name: 'First' }]),
    places: vi.fn().mockResolvedValue([{ id: 'city1', kind: 'city', name: 'Erbil' }]),
    customers: vi.fn().mockResolvedValue([{ id: 'c1', code: 'C1', name: 'Shifa' }]),
  }) as unknown as AdminApi & { exportOrders: ReturnType<typeof vi.fn> }

describe('export of orders to Excel (step 5.105)', () => {
  it('sends the chosen filters and layout and saves the file', async () => {
    const api = admin()
    render(<OrdersExport admin={api} />)
    await userEvent.click(screen.getByRole('button', { name: 'Export orders to Excel' }))
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Status' }), 'delivered')
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Driver' }), 'd1')
    expect(screen.getAllByRole('option', { name: 'rep@t1' })).toHaveLength(1)       // only the visitor list
    expect(screen.getAllByRole('option', { name: 'driver@t1' })).toHaveLength(2)    // the visitor list and the driver list
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'City' }), 'city1')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Customer type' }), 'Pharmacy')
    await userEvent.click(screen.getByRole('radio', { name: 'One row per product line' }))
    await userEvent.click(screen.getByRole('button', { name: 'Download file' }))
    await waitFor(() => expect(api.exportOrders).toHaveBeenCalledWith(expect.objectContaining({ status: 'delivered', driverId: 'd1', cityId: 'city1', customerType: 'Pharmacy', layout: 'line' })))
    expect(saved).toHaveBeenCalledWith('orders-line.csv', 'number\n1\n', 'text/csv;charset=utf-8')
    expect(await screen.findByText('The file was saved.')).toBeInTheDocument()
  })

  it('finds a customer by search and shows the error of the server', async () => {
    const api = admin(vi.fn().mockRejectedValue(new ApiError(409, 'CONFLICT')))
    render(<OrdersExport admin={api} />)
    await userEvent.click(screen.getByRole('button', { name: 'Export orders to Excel' }))
    await userEvent.type(await screen.findByRole('textbox', { name: 'Find a customer' }), 'shi')
    await userEvent.click(screen.getByRole('button', { name: 'Search' }))
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Customer' }), 'c1')
    await userEvent.click(screen.getByRole('button', { name: 'Download file' }))
    await waitFor(() => expect(api.exportOrders).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'c1' })))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many rows')
  })
})
