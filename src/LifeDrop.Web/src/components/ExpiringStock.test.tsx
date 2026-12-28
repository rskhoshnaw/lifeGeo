import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ExpiringStock } from './ExpiringStock.tsx'
import type { AdminApi, ExpiringBatchRow } from '../api/admin.ts'
import { t } from '../i18n.ts'

// Plan step 5.135: the batches that expire soon, with the days left; the period goes to the server.
describe('expiring stock (step 5.135)', () => {
  it('shows the batches and asks again for another number of days', async () => {
    const row: ExpiringBatchRow = { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Main', productId: 'p1', productCode: 'P', productName: 'Product', unit: 'box', batchNumber: 'A', expiryDate: '2027-01-26', quantity: 5, daysLeft: 30 }
    const expiringBatches = vi.fn().mockResolvedValue([row])
    const admin = { expiringBatches } as unknown as AdminApi
    render(<ExpiringStock admin={admin} />)
    expect(await screen.findByText('2027-01-26')).toBeTruthy()
    expect(screen.getByText('P Product (Box)')).toBeTruthy()
    expect(screen.getByText('30')).toBeTruthy()
    expect(expiringBatches).toHaveBeenLastCalledWith(90)

    const days = screen.getByRole('spinbutton')
    await userEvent.clear(days)
    await userEvent.type(days, '365')
    await waitFor(() => expect(expiringBatches).toHaveBeenLastCalledWith(365))
  })

  it('the CSV button saves the batches of the report', async () => {
    const row: ExpiringBatchRow = { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Main', productId: 'p1', productCode: 'P', productName: 'Product', unit: 'box', batchNumber: 'A', expiryDate: '2027-01-26', quantity: 5, daysLeft: 30 }
    const admin = { expiringBatches: vi.fn().mockResolvedValue([row]) } as unknown as AdminApi
    const download = vi.spyOn(await import('./download.ts'), 'downloadText').mockImplementation(() => {})
    render(<ExpiringStock admin={admin} />)
    await userEvent.click(await screen.findByRole('button', { name: 'CSV' }))
    expect(download).toHaveBeenCalledWith('expiring-stock-90-days.csv', expect.stringContaining('W1,Main,P,Product,box,A,2027-01-26,30,5'), 'text/csv;charset=utf-8')
    download.mockRestore()
  })

  it('says so when nothing expires in the period', async () => {
    const admin = { expiringBatches: vi.fn().mockResolvedValue([]) } as unknown as AdminApi
    render(<ExpiringStock admin={admin} />)
    expect(await screen.findByText(t('web.expiring.none'))).toBeTruthy()
  })
})
