import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, NewCustomerRow } from '../api/admin.ts'
import { NewCustomersReportView } from './NewCustomersReport.tsx'

const row = (userId: string, email: string | null, month: string, total: number, approved: number, cooperates: number, withLocation: number, byType: Record<string, number>): NewCustomerRow =>
  ({ userId, email, teamName: null, month, total, approved, cooperates, notCooperates: total - cooperates, withLocation, byType })
const ZERO = '00000000-0000-0000-0000-000000000000'

describe('new customers per visitor and month (step 5.95)', () => {
  const report = {
    fromMonth: '2026-06-01', toMonth: '2026-11-01',
    months: [row(ZERO, null, '2026-10-01', 3, 2, 1, 1, { Doctor: 1, Pharmacy: 2 })],
    rows: [row('a', 'a@t1', '2026-10-01', 2, 1, 1, 1, { Doctor: 1, Pharmacy: 1 }), row('b', 'b@t1', '2026-10-01', 1, 1, 0, 0, { Pharmacy: 1 })],
  }

  it('shows the total of the month first, then each visitor, and asks again for one chosen visitor', async () => {
    const newCustomersReport = vi.fn().mockResolvedValue(report)
    render(<NewCustomersReportView admin={{ newCustomersReport } as unknown as AdminApi} users={[{ id: 'a', email: 'a@t1' }, { id: 'b', email: 'b@t1' }]} filter={{ regionId: 'r1', teamId: '' }} />)
    expect(await screen.findByText('a@t1')).toBeInTheDocument()
    const rows = screen.getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(rows[0]).toContain('2026-10')
    expect(rows[0]).toContain('Total')
    expect(rows[0]).toContain('Doctor: 1 · Pharmacy: 2')
    expect(rows[1]).toContain('a@t1')
    expect(rows[2]).toContain('b@t1')
    expect(newCustomersReport).toHaveBeenLastCalledWith(expect.stringMatching(/^\d{4}-\d{2}$/), expect.stringMatching(/^\d{4}-\d{2}$/), '', 'r1', '')   // the filters of the report go along
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Visitor' }), 'b')
    await waitFor(() => expect(newCustomersReport).toHaveBeenLastCalledWith(expect.any(String), expect.any(String), 'b', 'r1', ''))
  })

  it('says so when nobody added a customer and quietly when it cannot be loaded', async () => {
    const { unmount } = render(<NewCustomersReportView admin={{ newCustomersReport: vi.fn().mockResolvedValue({ fromMonth: '2026-06-01', toMonth: '2026-11-01', months: [], rows: [] }) } as unknown as AdminApi} users={[]} filter={{ regionId: '', teamId: '' }} />)
    expect(await screen.findByText('No customer was added in these months.')).toBeInTheDocument()
    unmount()
    render(<NewCustomersReportView admin={{ newCustomersReport: vi.fn().mockRejectedValue(new Error('x')) } as unknown as AdminApi} users={[]} filter={{ regionId: '', teamId: '' }} />)
    expect(await screen.findByText('This report could not be loaded now.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
