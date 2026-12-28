import { useState } from 'react'
import type { KpiRow } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { Card } from './PageHead.tsx'
import { rankTeam, teamMeasures, visitSteps } from './teamCompare.ts'

const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })

// One bar per row from the same start line, the number beside it; the list itself is the table of the chart, so nothing is said by the length alone.
function Bars({ label, rows }: { label: string; rows: { id: string; name: string; value: number; rank?: number }[] }) {
  const top = Math.max(0, ...rows.map((r) => r.value))
  return (
    <ol className="space-y-1 text-sm" aria-label={label}>
      {rows.map((r) => (
        <li key={r.id} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] items-center gap-3 rounded-md px-2 py-1.5 hover:bg-slate-50 max-sm:grid-cols-1 max-sm:gap-1">
          <span className="flex min-w-0 gap-2">{r.rank !== undefined && <span className="w-5 shrink-0 text-end font-semibold text-slate-600">{r.rank}</span>}<bdi className="truncate" title={r.name}>{r.name}</bdi></span>
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="h-4 rounded-e-[4px] bg-chart-1" style={{ width: `${top > 0 ? Math.max(0, r.value / top) * 75 : 0}%`, minWidth: r.value > 0 ? '2px' : 0 }} />
            <bdi dir="ltr" className="shrink-0 font-semibold">{number(r.value)}</bdi>
          </span>
        </li>
      ))}
    </ol>
  )
}

// The visitors beside each other (design guide 4.15), from the same report as the scoreboard: a rank by what was done or sold. The score above is about habits and stays apart from it.
export function TeamCompare({ users, total }: { users: KpiRow[]; total: KpiRow }) {
  const measures = teamMeasures(users)
  const [chosen, setChosen] = useState('')
  const measure = measures.find((m) => m.id === chosen) ?? measures[0]!
  const name = (m: typeof measure) => t(m.label) + (m.currency ? ` (${m.currency})` : '')
  if (users.length === 0) return null
  return (
    <div className="grid items-start gap-5 xl:grid-cols-12">
      <Card title={t('web.team.compare')} note={t('web.team.compareNote')} className="xl:col-span-8" actions={(
        <Field><select aria-label={t('web.team.measure')} value={measure.id} onChange={(e) => setChosen(e.target.value)}>{measures.map((m) => <option key={m.id} value={m.id}>{name(m)}</option>)}</select></Field>
      )}>
        <Bars label={name(measure)} rows={rankTeam(users, measure).map((r) => ({ ...r, id: r.userId }))} />
      </Card>
      <Card title={t('web.team.steps')} note={t('web.team.stepsNote')} className="xl:col-span-4">
        <Bars label={t('web.team.steps')} rows={visitSteps(total.counts).map(([label, value]) => ({ id: label, name: t(label), value }))} />
      </Card>
    </div>
  )
}
