import { useState } from 'react'
import { t } from '../i18n.ts'
import type { FlowMonth } from './accountingData.ts'
import { niceMax } from './dashboardData.ts'
import { amount, money } from './money.ts'

const short = (value: number) => value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })

// Money in against money paid back, two thin bars per month on one axis. Time runs left to right in every language; the numbers are also in the table under the chart.
export function FlowChart({ months, currency }: { months: FlowMonth[]; currency: string }) {
  const [at, setAt] = useState<number | null>(null)
  const top = niceMax(Math.max(...months.map((m) => Math.max(m.inflow, m.outflow))))
  const shown = at === null ? null : months[at]
  return (
    <div>
      <div className="mb-3 flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-chart-2" />{t('web.daily.received')}</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-slate-400" />{t('web.daily.paidOut')}</span>
        {shown && <span role="status" className="ms-auto text-slate-900"><bdi>{shown.month}</bdi>: {money(shown.inflow, currency)} / {money(shown.outflow, currency)}</span>}
      </div>
      <div dir="ltr" className="flex gap-3">
        <div className="flex h-48 flex-col justify-between text-end text-xs leading-none text-slate-500" aria-hidden="true"><span>{short(top)}</span><span>{short(top / 2)}</span><span>0</span></div>
        <div className="min-w-0 flex-1">
          <div className="relative flex h-48 border-b border-t" onPointerLeave={() => setAt(null)}>
            <span className="absolute inset-x-0 top-1/2 border-t" aria-hidden="true" />
            {months.map((m, i) => (
              <div key={m.month} role="img" tabIndex={0} aria-label={`${m.month}: ${t('web.daily.received')} ${amount(m.inflow)}, ${t('web.daily.paidOut')} ${amount(m.outflow)} ${currency}`}
                className={`relative flex flex-1 items-end justify-center gap-0.5 ${at === i ? 'bg-slate-100/60' : ''}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
                <span className="w-1/4 max-w-6 rounded-t-sm bg-chart-2" style={{ height: `${(m.inflow / top) * 100}%` }} />
                <span className="w-1/4 max-w-6 rounded-t-sm bg-slate-400" style={{ height: `${(m.outflow / top) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="mt-2 flex text-xs text-slate-500" aria-hidden="true">{months.map((m) => <span key={m.month} className="flex-1 text-center">{m.month.slice(5)}/{m.month.slice(2, 4)}</span>)}</div>
        </div>
      </div>
      <details className="mt-4 text-sm">
        <summary className="w-fit cursor-pointer text-slate-600">{t('web.dash.asTable')}</summary>
        <div className="table-scroll mt-2"><table className="w-full">
          <thead><tr><th>{t('web.kpiCompare.month')}</th><th>{t('web.daily.received')}</th><th>{t('web.daily.paidOut')}</th></tr></thead>
          <tbody>{months.map((m) => <tr key={m.month}><td>{m.month}</td><td>{amount(m.inflow)}</td><td>{amount(m.outflow)}</td></tr>)}</tbody>
        </table></div>
      </details>
    </div>
  )
}
