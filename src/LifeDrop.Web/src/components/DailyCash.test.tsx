import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DailyCash } from './DailyCash.tsx'
import type { AdminApi, DailyCashRow } from '../api/admin.ts'
import { t } from '../i18n.ts'

// Plan step 5.136: the report shows each day's figures, asks the server again when the period changes, and downloads the CSV.
describe('daily cash (step 5.136)', () => {
  it('shows the figures and asks again for another period', async () => {
    const row: DailyCashRow = { day: '2026-12-27', currency: 'IQD', cashSales: 1000, creditSales: 500, received: 500, paidOut: 50 }
    const dailyCash = vi.fn().mockResolvedValue([row])
    render(<DailyCash admin={{ dailyCash } as unknown as AdminApi} />)
    expect(await screen.findByText('1,000')).toBeTruthy()
    expect(screen.getAllByText('500', { selector: 'td' })).toHaveLength(2)
    expect(screen.getByText('50')).toBeTruthy()
    expect(dailyCash).toHaveBeenCalledWith(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/))

    const [from] = document.querySelectorAll('input[type="date"]') as NodeListOf<HTMLInputElement>
    await userEvent.clear(from)
    await userEvent.type(from, '2026-12-01')
    await waitFor(() => expect(dailyCash).toHaveBeenLastCalledWith('2026-12-01', expect.any(String)))
  })

  it('the CSV button saves the rows, and an empty period says so', async () => {
    const row: DailyCashRow = { day: '2026-12-27', currency: 'IQD', cashSales: 1000, creditSales: 500, received: 500, paidOut: 50 }
    const download = vi.spyOn(await import('./download.ts'), 'downloadText').mockImplementation(() => {})
    const { unmount } = render(<DailyCash admin={{ dailyCash: vi.fn().mockResolvedValue([row]) } as unknown as AdminApi} />)
    await userEvent.click(await screen.findByRole('button', { name: 'CSV' }))
    expect(download).toHaveBeenCalledWith(expect.stringMatching(/^daily-cash-.*\.csv$/), expect.stringContaining('2026-12-27,IQD,1000,500,500,50'), 'text/csv;charset=utf-8')
    download.mockRestore()
    unmount()

    render(<DailyCash admin={{ dailyCash: vi.fn().mockResolvedValue([]) } as unknown as AdminApi} />)
    expect(await screen.findByText(t('web.daily.none'))).toBeTruthy()
  })
})
