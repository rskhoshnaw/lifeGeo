import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { t } from '../i18n.ts'
import type { Money } from './dashboardData.ts'
import { number } from './figures.ts'

export type KpiTone = 'brand' | 'info' | 'good' | 'bad' | 'none'
const wells: Record<KpiTone, string> = { brand: 'bg-brand-50 text-brand-700', info: 'bg-blue-100 text-blue-700', good: 'bg-green-100 text-green-800', bad: 'bg-red-100 text-red-700', none: 'bg-slate-100 text-slate-600' }

/** One number with its name and icon; with onOpen the whole card is the way to the page behind the number. */
export function KpiCard({ label, icon: Icon, tone, value, start, end, error, onOpen }: { label: string; icon: LucideIcon; tone: KpiTone; value: ReactNode; start?: ReactNode; end?: ReactNode; error?: string | null; onOpen?: () => void }) {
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
    : <div className="panel kpi-card" role="group" aria-label={label}>{body}</div>
}

/** A number the system does not keep yet: a dash, never an invented value. */
export function SoonKpi({ label, icon }: { label: string; icon: LucideIcon }) {
  return <KpiCard label={label} icon={icon} tone="none" value={t('web.reports.noValue')} start={t('web.planned.noNumber')} />
}

export function MoneyValue({ list }: { list: Money[] }) {
  if (list.length === 0) return <>0</>
  return <>{list.map((m, i) => <span key={m.currency} className={`block whitespace-nowrap ${i > 0 ? 'text-base' : ''}`}><bdi>{number(m.total)}</bdi> <span className="text-sm font-medium text-slate-500">{m.currency}</span></span>)}</>
}
