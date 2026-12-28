import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, Customer, Me, Warehouse, WarehouseStockRow } from '../api/admin.ts'
import { Warehouses, WarehousesPage } from './OrdersPage.tsx'

describe('warehouses and wholesalers (step 5.59)', () => {
  it('makes a wholesaler warehouse from a customer of type Wholesaler and shows whose it is', async () => {
    const warehouses = vi.fn().mockResolvedValue([{ id: 'w1', code: 'WE', name: 'Karwan', status: 'active', kind: 'wholesaler', customerId: 'c1', customerName: 'Karwan Pharma' }] as Warehouse[])
    const customers = vi.fn().mockResolvedValue([{ id: 'c1', code: 'W1', name: 'Karwan Pharma', type: 'Wholesaler' }, { id: 'c2', code: 'W2', name: 'Azad Pharma', type: 'Wholesaler' }] as Customer[])
    const createWarehouse = vi.fn().mockResolvedValue({ id: 'w2' })
    const admin = { warehouses, customers, createWarehouse, places: async () => [], cityWarehouses: async () => [] } as unknown as AdminApi
    const user = userEvent.setup()
    render(<Warehouses admin={admin} />)
    expect(await screen.findByRole('cell', { name: 'Wholesaler Karwan Pharma' })).toBeInTheDocument()   // the warehouse list names the customer
    expect(screen.queryByRole('dialog')).toBeNull()   // the form opens in a pop-up
    await user.click(screen.getByRole('button', { name: 'Add warehouse' }))
    expect(screen.queryByRole('combobox', { name: 'Wholesaler (customer)' })).toBeNull()   // only for the wholesaler kind
    await user.selectOptions(screen.getByRole('combobox', { name: 'Warehouse type' }), 'wholesaler')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Wholesaler (customer)' }), 'c2')
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Azad Pharma')   // the name is taken from the customer
    await user.type(screen.getByRole('textbox', { name: 'Code' }), 'WA')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add warehouse' }))
    expect(createWarehouse).toHaveBeenCalledWith('WA', 'Azad Pharma', 'wholesaler', expect.objectContaining({ customerId: 'c2' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(warehouses).toHaveBeenCalledTimes(2)   // the list behind it is read again
  })

  it('offers drivers as staff of a company warehouse (owner request 2026-12-01)', async () => {
    const warehouses = vi.fn().mockResolvedValue([{ id: 'w1', code: 'W1', name: 'North warehouse', status: 'active', kind: 'company' }] as Warehouse[])
    const users = vi.fn().mockResolvedValue([
      { id: 'k1', email: 'keeper@t1', roles: ['WarehouseManager'] },
      { id: 'd1', email: 'driver@t1', roles: ['Driver'] },
      { id: 'r1', email: 'rep@t1', roles: ['SalesRep'] },
    ])
    const addWarehouseStaff = vi.fn().mockResolvedValue(undefined)
    const admin = { warehouses, users, addWarehouseStaff, warehouseStaff: async () => [], customers: async () => [], places: async () => [], cityWarehouses: async () => [] } as unknown as AdminApi
    const user = userEvent.setup()
    render(<Warehouses admin={admin} />)
    await user.click(await screen.findByRole('button', { name: 'Staff of North warehouse' }))
    const pick = await screen.findByRole('combobox', { name: 'Choose a warehouse worker…' })
    expect(screen.getByRole('option', { name: 'keeper@t1' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'driver@t1 (driver)' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'rep@t1' })).toBeNull()
    await user.selectOptions(pick, 'd1')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(addWarehouseStaff).toHaveBeenCalledWith('w1', 'd1')
  })

  it('links an old wholesaler warehouse to its customer', async () => {
    const warehouses = vi.fn().mockResolvedValue([{ id: 'w9', code: 'OLD', name: 'Old wholesaler', status: 'active', kind: 'wholesaler', cityId: 'c1' }] as Warehouse[])
    const customers = vi.fn().mockResolvedValue([{ id: 'c2', code: 'W2', name: 'Azad Pharma', type: 'Wholesaler' }] as Customer[])
    const updateWarehouse = vi.fn().mockResolvedValue(undefined)
    render(<Warehouses admin={{ warehouses, customers, updateWarehouse, places: async () => [], cityWarehouses: async () => [] } as unknown as AdminApi} />)
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Link Old wholesaler to a wholesaler customer' }), 'c2')
    expect(updateWarehouse).toHaveBeenCalledWith('w9', 'Old wholesaler', 'active', expect.objectContaining({ cityId: 'c1', customerId: 'c2' }))
  })

  it('sets the cities of a company warehouse and shows which warehouse has a city now (step 5.67)', async () => {
    const warehouses = vi.fn().mockResolvedValue([
      { id: 'w1', code: 'W1', name: 'North warehouse', status: 'active', kind: 'company' },
      { id: 'w2', code: 'W2', name: 'South warehouse', status: 'active', kind: 'company' },
      { id: 'ww', code: 'WW', name: 'A wholesaler', status: 'active', kind: 'wholesaler' },
    ] as Warehouse[])
    const cityWarehouses = vi.fn().mockResolvedValue([
      { cityId: 'a', cityName: 'City A', warehouseId: 'w1', warehouseName: 'North warehouse' },
      { cityId: 'c', cityName: 'City C', warehouseId: 'w2', warehouseName: 'South warehouse' },
    ])
    const setWarehouseCities = vi.fn().mockResolvedValue(undefined)
    const places = vi.fn().mockResolvedValue([{ id: 'a', name: 'City A' }, { id: 'b', name: 'City B' }, { id: 'c', name: 'City C' }])
    const admin = { warehouses, customers: async () => [], places, cityWarehouses, setWarehouseCities, provinces: async () => [] } as unknown as AdminApi
    const user = userEvent.setup()
    render(<Warehouses admin={admin} />)
    expect(await screen.findByRole('cell', { name: 'City A' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cities of A wholesaler' })).toBeNull()   // a wholesaler serves no city
    await user.click(screen.getByRole('button', { name: 'Cities of North warehouse' }))
    expect(await screen.findByRole('checkbox', { name: 'City A' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /City C/ })).not.toBeChecked()
    expect(screen.getByText('(now South warehouse)')).toBeInTheDocument()   // City C is South's now: ticking it moves it
    await user.click(screen.getByRole('checkbox', { name: 'City B' }))
    await user.click(screen.getByRole('button', { name: 'Save cities' }))
    expect(setWarehouseCities).toHaveBeenCalledWith('w1', ['a', 'b'])
  })

  // Step 5.78: one tick for all the cities of a province (every province has a warehouse)
  it('ticks all the cities of a province for a warehouse at once, keeping the ones already ticked', async () => {
    const warehouses = vi.fn().mockResolvedValue([{ id: 'w1', code: 'W1', name: 'North warehouse', status: 'active', kind: 'company' }] as Warehouse[])
    const setWarehouseCities = vi.fn().mockResolvedValue(undefined)
    const places = vi.fn().mockResolvedValue([
      { id: 'a', name: 'City A', provinceId: 'p1' }, { id: 'b', name: 'City B', provinceId: 'p1' }, { id: 'c', name: 'City C', provinceId: 'p2' }, { id: 'd', name: 'City D', provinceId: null },
    ])
    const admin = {
      warehouses, customers: async () => [], places, setWarehouseCities, cityWarehouses: async () => [{ cityId: 'd', cityName: 'City D', warehouseId: 'w1', warehouseName: 'North warehouse' }],
      provinces: async () => [{ id: 'p1', name: 'North province', cityCount: 2 }, { id: 'p2', name: 'South province', cityCount: 1 }],
    } as unknown as AdminApi
    const user = userEvent.setup()
    render(<Warehouses admin={admin} />)
    await user.click(await screen.findByRole('button', { name: 'Cities of North warehouse' }))
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Tick all cities of the province' }), 'p1')
    expect(screen.getByRole('checkbox', { name: 'City A' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'City B' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'City C' })).not.toBeChecked()      // another province
    await user.click(screen.getByRole('button', { name: 'Save cities' }))
    expect(setWarehouseCities).toHaveBeenCalledWith('w1', ['d', 'a', 'b'])          // City D was ticked already and stays
  })
})

describe('warehouses page (step 5.144)', () => {
  const stock: WarehouseStockRow = { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'North warehouse', cityId: null, cityName: null, productId: 'a', productCode: 'A', productName: 'Cough syrup', unit: 'box', quantity: 10, counted: true }
  const make = () => ({
    warehouses: async () => [], customers: async () => [], places: async () => [], cityWarehouses: async () => [], warehouseStock: async () => [stock],
    warehouseMovements: vi.fn().mockResolvedValue([]), expiringBatches: async () => [], expiryFlags: vi.fn().mockResolvedValue([]), shortages: async () => ({ days: 30, products: [], open: [] }),
  })
  const who = (permissions: string[]) => ({ id: 'm', email: 'm@t1', roles: [], permissions }) as Me

  it('keeps a count that is typed but not saved while another view is open', async () => {
    const user = userEvent.setup()
    render(<WarehousesPage admin={make() as unknown as AdminApi} me={who(['warehouses.manage'])} />)
    await user.click(screen.getByRole('tab', { name: 'Stock per warehouse' }))
    await user.click(await screen.findByRole('button', { name: 'Stock of North warehouse' }))
    const box = screen.getByRole('spinbutton', { name: 'Quantity of Cough syrup' })
    await user.clear(box)
    await user.type(box, '7')
    await user.click(screen.getByRole('tab', { name: 'Stock movements' }))
    await user.click(screen.getByRole('tab', { name: 'Stock per warehouse' }))
    expect(screen.getByRole('spinbutton', { name: 'Quantity of Cough syrup' })).toHaveValue(7)
  })

  it('shows a reader of reports the figures only', async () => {
    const admin = make()
    const user = userEvent.setup()
    render(<WarehousesPage admin={admin as unknown as AdminApi} me={who(['reports.read'])} />)
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Stock per warehouse', 'Stock movements', 'Expiring stock'])
    expect(await screen.findByRole('button', { name: 'Stock of North warehouse' })).toHaveTextContent('Details')
    await user.click(screen.getByRole('tab', { name: 'Expiring stock' }))
    expect(admin.expiryFlags).not.toHaveBeenCalled()   // only a manager chooses which products track expiry
  })
})
