import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, VisitImpactRow } from '../api/admin.ts'
import { VisitImpactReport } from './VisitImpactReport.tsx'

const row = (userId: string, email: string | null, completed: number, matured: number, withOrder: number, rate: number | null): VisitImpactRow => ({ userId, email, teamName: null, completed, matured, withOrder, rate })
const filter = { from: '2026-09-01', to: '2026-10-05', regionId: 'r1', teamId: '', customerType: 'Pharmacy' }

describe('do visits lead to orders? (step 5.98)', () => {
  it('shows each visitor and the total with the share, and asks again for another window', async () => {
    const visitImpact = vi.fn().mockResolvedValue({ from: filter.from, to: filter.to, days: 7, total: row('0', null, 6, 5, 2, 40), rows: [row('a', 'a@t1', 5, 4, 1, 25), row('b', 'b@t1', 1, 1, 1, 100)] })
    render(<VisitImpactReport admin={{ visitImpact } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('a@t1')).toBeInTheDocument()
    expect(visitImpact).toHaveBeenLastCalledWith('2026-09-01', '2026-10-05', 7, 'r1', '', 'Pharmacy')           // the filters of the report go along
    const rows = screen.getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(rows[0]).toContain('25%')
    expect(rows[2]).toContain('Total')
    expect(rows[2]).toContain('40%')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Days after the visit' }), '14')
    await waitFor(() => expect(visitImpact).toHaveBeenLastCalledWith('2026-09-01', '2026-10-05', 14, 'r1', '', 'Pharmacy'))
  })

  it('shows a dash when nothing has matured and says so quietly when there is nothing or it fails', async () => {
    const { unmount } = render(<VisitImpactReport admin={{ visitImpact: vi.fn().mockResolvedValue({ from: '', to: '', days: 7, total: row('0', null, 1, 0, 0, null), rows: [row('a', 'a@t1', 1, 0, 0, null)] }) } as unknown as AdminApi} filter={filter} />)
    expect((await screen.findAllByText('—')).length).toBe(2)
    unmount()
    const { unmount: second } = render(<VisitImpactReport admin={{ visitImpact: vi.fn().mockResolvedValue({ from: '', to: '', days: 7, total: row('0', null, 0, 0, 0, null), rows: [] }) } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('No completed visit in this range.')).toBeInTheDocument()
    second()
    render(<VisitImpactReport admin={{ visitImpact: vi.fn().mockRejectedValue(new Error('x')) } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('This report could not be loaded now.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
