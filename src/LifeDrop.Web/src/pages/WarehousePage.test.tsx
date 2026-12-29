import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Driver, Order } from '../api/admin.ts'
import { WarehousePage } from './WarehousePage.tsx'

const order = (n: number, warehouseId: string, status: Order['status'] = 'ready') =>
  ({ id: `o${n}`, number: `O-${n}`, customerCode: 'C-1', customerName: 'Shifa', warehouseId, warehouseName: warehouseId, status, createdAt: '2026-12-20T08:00:00Z', items: [] }) as unknown as Order

describe('hand many orders to one driver at once (step 5.173)', () => {
  it('offers only the drivers of every ticked order\'s warehouse, and hands them all over the same way as one', async () => {
    const user = userEvent.setup()
    const orders = [order(1, 'w1'), order(2, 'w1'), order(3, 'w2')]
    const drivers: Driver[] = [{ id: 'd1', email: 'd1@t1', warehouseIds: ['w1'] }, { id: 'd2', email: 'd2@t1', warehouseIds: ['w2'] }]
    const handOver = vi.fn(async () => undefined)
    const admin = {
      warehouseOrders: async () => orders, drivers: async () => drivers, handOver, deliveryIssues: async () => [], warehouseStock: async () => [],
    } as unknown as AdminApi
    render(<WarehousePage admin={admin} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select O-1' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select O-2' }))
    const driverSelect = screen.getByRole('combobox', { name: 'Driver' })
    expect(within(driverSelect).queryByRole('option', { name: 'd2@t1' })).toBeNull()   // not a driver of w1
    expect(within(driverSelect).getByRole('option', { name: 'd1@t1' })).toBeInTheDocument()
    await user.selectOptions(driverSelect, 'd1')
    await user.click(screen.getByRole('button', { name: 'Hand 2 orders over' }))
    expect(handOver).toHaveBeenCalledWith('o1', 'd1')
    expect(handOver).toHaveBeenCalledWith('o2', 'd1')
    expect(handOver).not.toHaveBeenCalledWith('o3', expect.anything())
  })

  it('offers every driver when none is staff of the order\'s warehouse, so an order is never stuck', async () => {
    const user = userEvent.setup()
    const admin = {
      warehouseOrders: async () => [order(1, 'w9')], drivers: async () => [{ id: 'd1', email: 'd1@t1', warehouseIds: ['w1'] }] as Driver[], handOver: vi.fn(async () => undefined), deliveryIssues: async () => [], warehouseStock: async () => [],
    } as unknown as AdminApi
    render(<WarehousePage admin={admin} />)
    await user.click(await screen.findByRole('checkbox', { name: 'Select O-1' }))
    expect(within(screen.getByRole('combobox', { name: 'Driver' })).getByRole('option', { name: 'd1@t1' })).toBeInTheDocument()
  })
})
