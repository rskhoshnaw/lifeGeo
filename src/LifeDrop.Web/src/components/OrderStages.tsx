import { Check, X } from 'lucide-react'
import type { Order } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { iraqTime } from './when.ts'

type Status = Order['status']
// The way of an order in five stages; the three steps of the driver are one stage, which shows the step it is at.
const stages: { label: TextKey; of: Status[] }[] = [
  { label: 'web.orders.status.placed', of: ['placed'] },
  { label: 'web.orders.status.preparing', of: ['preparing'] },
  { label: 'web.orders.status.ready', of: ['ready'] },
  { label: 'web.stages.out', of: ['handed_over', 'picked_up', 'on_the_way'] },
  { label: 'web.orders.status.delivered', of: ['delivered'] },
]
const when = iraqTime()

/** Where the order is, with the time each stage was reached (from the order's own history). A cancelled or undelivered order ends in a red stage after the last one it reached. */
export function OrderStages({ order }: { order: Pick<Order, 'status' | 'history'> }) {
  const history = order.history ?? []
  const ended = order.status === 'cancelled' || order.status === 'delivery_failed'
  const reached = (i: number) => history.find((h) => (stages[i]!.of as string[]).includes(h.status))
  const last = stages.reduce((found, _, i) => (reached(i) ? i : found), 0)
  const current = ended ? last : stages.findIndex((s) => s.of.includes(order.status))
  const shown = ended ? stages.slice(0, last + 1) : stages
  const box = 'min-w-28 flex-1 rounded-md border px-3 py-2 text-center text-xs'
  const time = (at: string | undefined) => (at ? <span className="block text-slate-600">{when.format(new Date(at))}</span> : null)
  return (
    <ol aria-label={t('web.stages.title')} className="flex gap-2 overflow-x-auto pb-1">
      {shown.map((s, i) => {
        const now = i === current && !ended
        const done = i <= current
        return (
          <li key={s.label} aria-current={now ? 'step' : undefined} className={`${box} ${now ? 'border-brand-500 bg-brand-50' : done ? 'border-transparent bg-brand-50' : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
            <span className={`flex items-center justify-center gap-1 font-semibold ${done ? 'text-brand-800' : ''}`}>
              {done && !now && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
              {t(now && i === 3 ? (`web.orders.status.${order.status}` as TextKey) : s.label)}
            </span>
            {done && time(reached(i)?.at)}
          </li>
        )
      })}
      {ended && (
        <li aria-current="step" className={`${box} border-red-700 bg-red-100`}>
          <span className="flex items-center justify-center gap-1 font-semibold text-red-700"><X className="size-3.5 shrink-0" aria-hidden="true" />{t(`web.orders.status.${order.status}` as TextKey)}</span>
          {time(history.findLast((h) => h.status === order.status)?.at)}
        </li>
      )}
    </ol>
  )
}
