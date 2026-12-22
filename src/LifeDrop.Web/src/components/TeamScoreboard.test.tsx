import { render, screen } from '@testing-library/react'
import type { KpiRow } from '../api/admin.ts'
import { TeamScoreboard } from './TeamScoreboard.tsx'
import { MIN_PLANNED, scoreVisitors } from './teamScore.ts'

const user = (id: string, planned: number, completion: number | null, delay: number | null, overdue: number | null, orders = 0, newCustomers = 0): KpiRow => ({
  userId: id, email: `${id}@t1`, teamName: null,
  counts: { visitsPlanned: planned, orders, approvedNewCustomers: newCustomers } as KpiRow['counts'],
  rates: { visitCompletion: completion, visitFailure: null, delay, orderDelivery: null, followUpOverdue: overdue },
})

describe('the team scoreboard (step 5.99)', () => {
  it('scores the habits, ranks by score with equal scores sharing a place, and leaves out those with too few visits', () => {
    const rows = scoreVisitors([
      user('c', 20, 80, 20, 0),          // (80 + 80 + 100) / 3 = 86.7
      user('a', 20, 90, 10, 10),         // (90 + 90 + 90) / 3 = 90
      user('b', 20, 90, 10, 10),         // the same as a
      user('few', MIN_PLANNED - 1, 100, 0, 0),   // too few visits: not ranked, however good
      user('nodelay', 10, 70, null, null),       // only the parts that can be worked out: 70
    ])
    expect(rows.map((r) => [r.email, r.score, r.rank])).toEqual([['a@t1', 90, 1], ['b@t1', 90, 1], ['c@t1', 86.7, 3], ['nodelay@t1', 70, 4], ['few@t1', null, null]])
  })

  it('never uses sales: orders and new customers are shown but do not change the score', () => {
    const [plain] = scoreVisitors([user('a', 10, 80, 10, 10)])
    const [busy] = scoreVisitors([user('a', 10, 80, 10, 10, 500, 40)])
    expect(busy!.score).toBe(plain!.score)
    expect([busy!.orders, busy!.newCustomers]).toEqual([500, 40])
  })

  it('shows the table with the places and dashes, and nothing without users', () => {
    const { container, rerender } = render(<TeamScoreboard users={[user('a', 20, 90, 10, 10, 7, 2), user('few', 2, 100, 0, 0)]} />)
    const rows = screen.getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(rows[0]).toContain('a@t1')
    expect(rows[0]).toContain('90%')
    expect(rows[1]).toContain('—')
    expect(screen.getByText(/does not count how much was sold/)).toBeInTheDocument()
    rerender(<TeamScoreboard users={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
