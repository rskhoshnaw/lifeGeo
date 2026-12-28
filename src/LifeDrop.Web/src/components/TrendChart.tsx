import { useState } from 'react'
import { t } from '../i18n.ts'
import { niceMax, type TrendDay } from './dashboardData.ts'

const full = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })
const short = (value: number) => value.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const label = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`

// Sales against money received, one axis, one currency. Time runs left to right in every language. The numbers are also in the table under the chart.
export function TrendChart({ days, currency }: { days: TrendDay[]; currency: string }) {
  const [at, setAt] = useState<number | null>(null)
  const top = niceMax(Math.max(...days.map((d) => Math.max(d.sales, d.received))))
  const x = (i: number) => (days.length < 2 ? 50 : (i / (days.length - 1)) * 100)
  const y = (value: number) => 100 - (value / top) * 100
  const line = (pick: (d: TrendDay) => number) => days.map((d, i) => `${x(i)},${y(pick(d))}`).join(' ')
  const shown = at === null ? null : days[at]
  return (
    <div>
      <div dir="ltr" className="flex gap-3">
        <div className="flex h-52 lg:h-80 flex-col justify-between text-end text-xs leading-none text-slate-500" aria-hidden="true">
          <span>{short(top)}</span><span>{short(top / 2)}</span><span>0</span>
        </div>
        <div className="min-w-0 flex-1 pe-4 ps-4">
          <div
            className="relative h-52 lg:h-80 rounded-sm"
            role="img"
            tabIndex={0}
            aria-label={t('web.dash.chartLabel', { currency })}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect()
              setAt(Math.min(days.length - 1, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * (days.length - 1)))))
            }}
            onPointerLeave={() => setAt(null)}
            onFocus={() => setAt(days.length - 1)}
            onBlur={() => setAt(null)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
              e.preventDefault()
              setAt(Math.min(days.length - 1, Math.max(0, (at ?? days.length - 1) + (e.key === 'ArrowRight' ? 1 : -1))))
            }}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
              {[0, 50, 100].map((v) => <line key={v} x1="0" x2="100" y1={v} y2={v} stroke="var(--color-slate-200)" vectorEffect="non-scaling-stroke" />)}
              {at !== null && <line x1={x(at)} x2={x(at)} y1="0" y2="100" stroke="var(--color-slate-400)" vectorEffect="non-scaling-stroke" />}
              <polyline fill="none" stroke="var(--color-chart-2)" strokeWidth="2" strokeDasharray="6 4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" points={line((d) => d.received)} />
              <polyline fill="none" stroke="var(--color-chart-1)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" points={line((d) => d.sales)} />
            </svg>
            {shown && at !== null && (
              <>
                {[[shown.received, 'bg-chart-2'], [shown.sales, 'bg-chart-1']].map(([value, tone]) => (
                  <span key={tone} className={`absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white ${tone}`} style={{ left: `${x(at)}%`, top: `${y(Number(value))}%` }} />
                ))}
                <div role="status" className={`popover pointer-events-none absolute top-1 z-10 whitespace-nowrap px-3 py-2 text-xs ${at > days.length / 2 ? '-translate-x-full' : ''}`} style={{ left: `calc(${x(at)}% + ${at > days.length / 2 ? '-12px' : '12px'})` }}>
                  <div className="text-slate-500">{shown.day}</div>
                  <div className="flex items-center gap-2"><span className="h-0.5 w-3 bg-chart-1" /><strong>{full(shown.sales)}</strong><span className="text-slate-600">{t('web.dash.sales')}</span></div>
                  <div className="flex items-center gap-2"><span className="h-0.5 w-3 bg-chart-2" /><strong>{full(shown.received)}</strong><span className="text-slate-600">{t('web.dash.received')}</span></div>
                </div>
              </>
            )}
          </div>
          <div className="relative mt-2 h-4 text-xs text-slate-500" aria-hidden="true">
            {days.map((d, i) => <span key={d.day} className={`absolute -translate-x-1/2 whitespace-nowrap ${i === days.length - 1 ? 'font-semibold text-slate-900' : i % 2 === 1 ? 'max-sm:hidden' : ''}`} style={{ left: `${x(i)}%` }}>{label(d.day)}</span>)}
          </div>
        </div>
      </div>
      <details className="mt-4 text-sm">
        <summary className="w-fit cursor-pointer text-slate-600">{t('web.dash.asTable')}</summary>
        <div className="table-scroll"><table className="mt-2 w-full">
          <thead><tr><th>{t('web.daily.day')}</th><th>{t('web.dash.sales')}</th><th>{t('web.dash.received')}</th></tr></thead>
          <tbody>{days.map((d) => <tr key={d.day} className="border-b"><td>{d.day}</td><td>{full(d.sales)}</td><td>{full(d.received)}</td></tr>)}</tbody>
        </table></div>
      </details>
    </div>
  )
}
