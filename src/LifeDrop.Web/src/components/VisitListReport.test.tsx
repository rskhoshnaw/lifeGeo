import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi, VisitList } from '../api/admin.ts'
import { VisitListReport, visitListCsv } from './VisitListReport.tsx'

const filter = { from: '2026-10-01', to: '2026-10-31', regionId: '', teamId: '', customerType: '' }
const report: VisitList = {
  from: '2026-10-01', to: '2026-10-31', truncated: false,
  rows: [
    { visitId: 'v1', date: '2026-10-20', arrivedAt: '2026-10-20T06:30:00Z', userId: 'u1', email: 'a@t', teamName: 'North', customerId: 'c1', code: 'C1', name: 'Shifa', type: 'Pharmacy', city: 'Erbil', status: 'Completed', unplanned: true, outcome: 'order_intent', note: '=1+1, later' },
  ],
}

const admin = () => ({
  visitList: vi.fn().mockResolvedValue(report),
  places: vi.fn().mockResolvedValue([{ id: 'city1', name: 'Erbil', provinceId: null }]),
  provinces: vi.fn().mockResolvedValue([]),
})

describe('visit report (step 5.119)', () => {
  it('shows each visit with the Iraq time and asks again when a filter changes', async () => {
    const api = admin()
    render(<VisitListReport admin={api as unknown as AdminApi} users={[{ id: 'u1', email: 'a@t' }]} filter={filter} />)
    expect(await screen.findByText('09:30')).toBeInTheDocument()
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'City' }), 'city1')
    await waitFor(() => expect(api.visitList).toHaveBeenLastCalledWith(expect.objectContaining({ cityId: 'city1', from: '2026-10-01' })))
  })

  it('prints only this table as the PDF', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    render(<VisitListReport admin={admin() as unknown as AdminApi} users={[]} filter={filter} />)
    await userEvent.click(await screen.findByRole('button', { name: 'PDF / print' }))
    expect(print).toHaveBeenCalled()
    expect(document.body).toHaveClass('print-visits')
    window.dispatchEvent(new Event('afterprint'))
    expect(document.body).not.toHaveClass('print-visits')
  })

  it('the Excel file starts with a byte order mark and disarms formulas', () => {
    const csv = visitListCsv(report)
    expect(csv.startsWith('\ufeff')).toBe(true)
    expect(csv).toContain(`"'=1+1, later"`)
  })
})
