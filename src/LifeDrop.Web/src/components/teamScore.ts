import type { KpiRow } from '../api/admin.ts'

// The team scoreboard (plan step 5.99) rewards what a visitor controls, not how much was sold: how many planned visits were completed, how many of the visits with a planned time were on time and
// how many follow-ups were not left overdue. The score (0-100) is the average of the parts that can be worked out. Someone with fewer than MIN_PLANNED planned visits is not ranked (a handful of
// visits says too little). New customers and orders are shown beside it but never counted in the score.
export const MIN_PLANNED = 5

export interface ScoreRow {
  userId: string
  email: string | null
  planned: number
  completion: number | null
  onTime: number | null
  followUps: number | null
  score: number | null
  rank: number | null
  newCustomers: number
  orders: number
}

const mean = (parts: (number | null)[]): number | null => {
  const known = parts.filter((p): p is number => p !== null)
  return known.length === 0 ? null : Math.round((known.reduce((sum, p) => sum + p, 0) / known.length) * 10) / 10
}

export function scoreVisitors(users: KpiRow[]): ScoreRow[] {
  const rows = users.map((u): ScoreRow => {
    const planned = u.counts.visitsPlanned
    const completion = u.rates.visitCompletion
    const onTime = u.rates.delay === null ? null : Math.round((100 - u.rates.delay) * 10) / 10
    const followUps = u.rates.followUpOverdue === null ? null : Math.round((100 - u.rates.followUpOverdue) * 10) / 10
    return { userId: u.userId, email: u.email, planned, completion, onTime, followUps, score: planned >= MIN_PLANNED ? mean([completion, onTime, followUps]) : null, rank: null, newCustomers: u.counts.approvedNewCustomers, orders: u.counts.orders }
  })
  const ranked = rows.filter((r) => r.score !== null).sort((a, b) => b.score! - a.score! || (a.email ?? '').localeCompare(b.email ?? ''))
  ranked.forEach((r, i) => {
    r.rank = i > 0 && ranked[i - 1]!.score === r.score ? ranked[i - 1]!.rank : i + 1   // the same score, the same place
  })
  return [...ranked, ...rows.filter((r) => r.score === null).sort((a, b) => (a.email ?? '').localeCompare(b.email ?? ''))]
}
