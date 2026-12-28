import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StockMovements } from './StockMovements.tsx'
import type { AdminApi, StockMovementRow } from '../api/admin.ts'
import { t } from '../i18n.ts'

// Plan step 5.134: the report shows opening, in, out and closing, and asks the server again when the period changes.
describe('stock movements (step 5.134)', () => {
  it('shows the rows and asks again for the chosen period', async () => {
    const row: StockMovementRow = { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Main', productId: 'p1', productCode: 'P', productName: 'Product', unit: 'box', opening: 0, in: 9, out: -3, closing: 6 }
    const warehouseMovements = vi.fn().mockResolvedValue([row])
    const admin = { warehouseMovements } as unknown as AdminApi
    render(<StockMovements admin={admin} />)
    expect(await screen.findByText('9')).toBeTruthy()
    expect(screen.getByText('P Product (Box)')).toBeTruthy()   // the unit in the user's language, not the code of the API
    expect(screen.getByText('-3')).toBeTruthy()
    expect(screen.getByText('6')).toBeTruthy()
    expect(warehouseMovements).toHaveBeenLastCalledWith('', '')

    const from = document.querySelector('input[type="date"]') as HTMLInputElement
    await userEvent.type(from, '2026-12-27')
    await waitFor(() => expect(warehouseMovements).toHaveBeenLastCalledWith('2026-12-27', ''))
  })

  it('the CSV button saves the rows of the report', async () => {
    const row: StockMovementRow = { warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'Main', productId: 'p1', productCode: 'P', productName: 'Product', unit: 'box', opening: 0, in: 9, out: -3, closing: 6 }
    const admin = { warehouseMovements: vi.fn().mockResolvedValue([row]) } as unknown as AdminApi
    const download = vi.spyOn(await import('./download.ts'), 'downloadText').mockImplementation(() => {})
    render(<StockMovements admin={admin} />)
    await userEvent.click(await screen.findByRole('button', { name: 'CSV' }))
    expect(download).toHaveBeenCalledWith('stock-movements-all-all.csv', expect.stringContaining('W1,Main,P,Product,box,0,9,-3,6'), 'text/csv;charset=utf-8')
    download.mockRestore()
  })

  it('says so when nothing moved', async () => {
    const admin = { warehouseMovements: vi.fn().mockResolvedValue([]) } as unknown as AdminApi
    render(<StockMovements admin={admin} />)
    await waitFor(() => expect(admin.warehouseMovements).toHaveBeenCalled())
    expect(await screen.findByText(t('web.movements.none'))).toBeTruthy()
  })
})
