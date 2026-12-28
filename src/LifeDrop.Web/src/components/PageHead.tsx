import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { Badge, type Tone } from './Badge.tsx'

/** The top of a list page: the name, and the one or two things that can be done here at the end of the line. */
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <h2 className="text-2xl font-bold">{title}</h2>
      {children && <div className="flex flex-wrap items-center gap-2 text-sm">{children}</div>}
    </div>
  )
}

export function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button className="tool-button bg-brand-700" onClick={onClick}><Plus className="size-4" aria-hidden="true" />{label}</button>
}

const tones: Record<string, Tone> = {
  placed: 'warn', collected: 'warn', pending: 'warn', requested: 'warn', sent: 'warn', new: 'warn',
  seen: 'info', picked_up: 'info', dispatched: 'info', preparing: 'info', ready: 'info', in_progress: 'info', handed_over: 'info', out_for_delivery: 'info', on_the_way: 'info',
  delivered: 'good', confirmed: 'good', completed: 'good', approved: 'good', given: 'good', received: 'good', active: 'good', paid: 'good', handled: 'good',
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
