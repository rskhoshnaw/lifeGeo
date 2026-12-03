import { render, screen } from '@testing-library/react'
import type { AdminApi, VisitCounts } from '../api/admin.ts'
import { VisitCountsReport, visitCountsCsv } from './VisitCountsReport.tsx'

const filter = { from: '2026-10-01', to: '2026-10-31', regionId: '', teamId: '', customerType: '' }
const report: VisitCounts = {
  from: '2026-10-01', to: '2026-10-31', customers: 2, completed: 4, failed: 1, truncated: false,
  rows: [
    { customerId: 'c1', code: 'C1', name: 'Shifa, Erbil', type: 'Pharmacy', completed: 3, failed: 0, visitors: 2, lastVisit: '2026-10-20' },
    { customerId: 'c2', code: 'C2', name: 'Dr Ali', type: 'Doctor', completed: 1, failed: 1, visitors: 1, lastVisit: null },
  ],
}

describe('visit counts report (step 5.114)', () => {
  it('lists the customers with their number of visits and the last visit', async () => {
    const visitCounts = vi.fn().mockResolvedValue(report)
    render(<VisitCountsReport admin={{ visitCounts } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('C1 · Shifa, Erbil')).toBeInTheDocument()
    expect(visitCounts).toHaveBeenCalledWith('2026-10-01', '2026-10-31', '', '', '')
    expect(screen.getByText('2026-10-20')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Excel file' })).toBeInTheDocument()
  })

  it('shows a quiet note when the report cannot be loaded, and a note when nothing was visited', async () => {
    const { unmount } = render(<VisitCountsReport admin={{ visitCounts: vi.fn().mockRejectedValue(new Error('x')) } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('The visit counts could not be loaded.')).toBeInTheDocument()
    unmount()
    render(<VisitCountsReport admin={{ visitCounts: vi.fn().mockResolvedValue({ ...report, rows: [], customers: 0 }) } as unknown as AdminApi} filter={filter} />)
    expect(await screen.findByText('No visits in these dates.')).toBeInTheDocument()
  })

  it('the Excel file quotes names with commas', () => {
    const csv = visitCountsCsv(report)
    expect(csv).toContain('"Shifa, Erbil"')
    expect(csv).toContain('C1,')
  })
})
