import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { t } from '../i18n.ts'
import { Badge, type Tone } from './Badge.tsx'

/** The top of a list page: the name (with a small count beside it, when the page knows one), and the one or two things that can be done here at the end of the line. */
export function PageHead({ title, note, badge, children }: { title: string; note?: ReactNode; badge?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="text-2xl font-bold">{title}</h2>{badge}</div>
        {note && <p className="mt-1 max-w-3xl text-sm text-slate-600">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 text-sm">{children}</div>}
    </div>
  )
}

/** One part of a page in its own frame: the name, a line that explains it, what can be done with it at the end of the line, then the content. */
export function Card({ title, note, actions, className = '', children }: { title: string; note?: ReactNode; actions?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <article className={`panel min-w-0 space-y-4 p-4 lg:p-6 ${className}`} aria-label={title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold">{title}</h3>
          {note && <p className="max-w-4xl text-sm text-slate-600">{note}</p>}
        </div>
        {actions && <div className="no-print flex flex-wrap gap-2 text-sm">{actions}</div>}
      </div>
      {children}
    </article>
  )
}

/** A thin bar under a number, for comparing the rows by eye; the number says the same, so a screen reader skips it. */
export function Share({ value, of }: { value: number; of: number }) {
  const width = of > 0 ? Math.min(100, Math.max(0, (value / of) * 100)) : 0
  return <span aria-hidden="true" className="mt-1 block h-1.5 w-28 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-chart-1" style={{ width: `${width}%` }} /></span>
}

export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button className="tool-button bg-brand-700" onClick={onClick}><Plus className="size-4" aria-hidden="true" />{label}</button>
}

const tones: Record<string, Tone> = {
  placed: 'warn', collected: 'warn', pending: 'warn', requested: 'warn', sent: 'warn',
  picked_up: 'info', dispatched: 'info', preparing: 'info', ready: 'info', in_progress: 'info', handed_over: 'info', out_for_delivery: 'info', on_the_way: 'info',
  delivered: 'good', confirmed: 'good', completed: 'good', approved: 'good', given: 'good', received: 'good', active: 'good', paid: 'good',
  failed: 'bad', delivery_failed: 'bad', rejected: 'bad', voided: 'bad', cancelled: 'neutral', superseded: 'neutral',
}
/** A status in a table: the same colour for the same meaning on every page; the word carries it. */
export function Status({ value, children }: { value: string; children: ReactNode }) {
  return <Badge tone={tones[value] ?? 'neutral'}>{children}</Badge>
}

/** The facts of one record as name and value; a value that is missing leaves no empty line. */
export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.filter(([, value]) => value !== null && value !== undefined && value !== '').map(([label, value]) => (
        <div key={label} className="facts-item"><dt className="text-xs text-slate-600">{label}</dt><dd className="font-medium">{value}</dd></div>
      ))}
    </dl>
  )
}

/** The end of a list that the server gives page by page: how many rows are here, and the button for the next ones. */
export function LoadMore({ count, busy = false, onClick }: { count: number; busy?: boolean; onClick: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-slate-600">
      <span>{t('web.list.loaded', { count })}</span>
      <button type="button" className="tool-button" disabled={busy} onClick={onClick}>{t('web.action.loadMore')}</button>
    </div>
  )
}
