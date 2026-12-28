import { Check, X } from 'lucide-react'
import type { Order } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { iraqTime } from './when.ts'

const road = ['handed_over', 'picked_up', 'on_the_way', 'dispatched']
const time = iraqTime()

/** Where an order stands: the five steps with the time each one was reached; a cancelled or undelivered order ends with a red step. The steps and times come from the order's own history. */
export function OrderSteps({ order }: { order: Pick<Order, 'status' | 'createdAt' | 'history'> }) {
  const status: string = order.status
  const failed = status === 'cancelled' || status === 'delivery_failed'
  const history = order.history ?? []
  // The statuses of one step; the last one reached gives the step its name ("handed to driver", then "on the way").
  const steps = [['placed'], ['preparing'], ['ready'], road, ['delivered']]
  const stepOf = (s: string) => steps.findIndex((list) => list.includes(s))
  const reached = failed ? Math.max(0, ...history.map((h) => stepOf(h.status))) : stepOf(status)
  const shown = failed ? [...steps.slice(0, reached + 1), [status]] : steps
  const last = failed ? shown.length - 1 : reached

  return (
    <ol aria-label={t('web.orders.steps')} className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:gap-0">
      {shown.map((list, i) => {
        const past = history.filter((h) => list.includes(h.status)).at(-1)
        const name = past?.status ?? (list.includes(status) ? status : list === road ? 'on_the_way' : list[0]!)
        const at = past?.at ?? (i === 0 ? order.createdAt : null)
        const bad = failed && i === last
        const done = i <= last
        return (
          <li key={list[0]} aria-current={i === last ? 'step' : undefined} className="relative flex min-w-0 flex-1 items-center gap-3 sm:flex-col sm:gap-1.5 sm:text-center">
            {i > 0 && <span aria-hidden="true" className={`absolute end-1/2 top-3.5 h-0.5 w-full -translate-y-1/2 max-sm:hidden ${done ? 'bg-brand-700' : 'bg-slate-200'}`} />}
            <span aria-hidden="true" className={`relative grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${bad ? 'bg-red-700 text-white' : done ? 'bg-brand-700 text-white' : 'border bg-white text-slate-500'}`}>
              {bad ? <X className="size-4" /> : i < last || status === 'delivered' ? <Check className="size-4" /> : i + 1}
            </span>
            <span className="min-w-0">
              <span className={`block text-sm ${i === last ? 'font-semibold' : done ? '' : 'text-slate-500'}`}>{t(`web.orders.status.${name}` as TextKey)}</span>
              {done && at && <span className="block text-xs text-slate-600">{time.format(new Date(at))}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
