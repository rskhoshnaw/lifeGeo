import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { Money } from './dashboardData.ts'

const number = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })

type Tone = 'brand' | 'info' | 'good' | 'bad'
const wells: Record<Tone, string> = { brand: 'bg-brand-50 text-brand-700', info: 'bg-blue-100 text-blue-700', good: 'bg-green-100 text-green-800', bad: 'bg-red-100 text-red-700' }

/** One number of a page with its name, a tinted icon and one or two notes below it; a button when it opens another page. */
export function KpiCard({ label, icon: Icon, tone, value, start, end, error, onOpen }: { label: string; icon: LucideIcon; tone: Tone; value: ReactNode; start?: ReactNode; end?: ReactNode; error?: string | null; onOpen?: () => void }) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm text-slate-600">{label}</span>
        <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${wells[tone]}`}><Icon className="size-5" strokeWidth={1.75} aria-hidden="true" /></span>
      </span>
      <span className="block text-2xl font-bold leading-tight text-slate-900">{value}</span>
      <span className="mt-auto flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-600">{error ? <span role="alert" className="text-red-700">{error}</span> : <><span>{start}</span><span>{end}</span></>}</span>
    </>
  )
  return onOpen
    ? <button className="panel kpi-card" onClick={onOpen}>{body}</button>
    : <div className="panel kpi-card">{body}</div>
}

/** Money per currency, one under the other: currencies are never added up. */
export function MoneyValue({ list }: { list: Money[] }) {
  if (list.length === 0) return <>0</>
  return <>{list.map((m, i) => <span key={m.currency} className={`block whitespace-nowrap ${i > 0 ? 'text-base' : ''}`}><bdi>{number(m.total)}</bdi> <span className="text-sm font-medium text-slate-500">{m.currency}</span></span>)}</>
}
