import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { t } from '../i18n.ts'

// Choosing several rows of a table (plan step 5.144): a tick per row, one in the heading for all rows shown, and a bar with what can be done with them.
// A row that is not in the list any more (another filter, a reload) is not chosen any more, so an action never touches a row nobody sees.
export function useTicks<T extends { id: string }>(rows: T[]) {
  const [ids, setIds] = useState<string[]>([])
  const chosen = rows.filter((r) => ids.includes(r.id))
  return {
    chosen,
    has: (id: string) => ids.includes(id),
    toggle: (id: string) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]),
    all: () => setIds(chosen.length === rows.length ? [] : rows.map((r) => r.id)),
    every: rows.length > 0 && chosen.length === rows.length,
    clear: () => setIds([]),
  }
}
export type Ticks = Pick<ReturnType<typeof useTicks>, 'has' | 'toggle' | 'all' | 'every' | 'clear'> & { chosen: unknown[] }

export function TickAll({ ticks }: { ticks: Ticks }) {
  return <th className="w-10"><input type="checkbox" aria-label={t('web.bulk.all')} checked={ticks.every} ref={(el) => { if (el) el.indeterminate = ticks.chosen.length > 0 && !ticks.every }} onChange={ticks.all} /></th>
}
export function Tick({ ticks, id, name }: { ticks: Ticks; id: string; name: string }) {
  return <td className="w-10"><input type="checkbox" aria-label={t('web.bulk.tick', { name })} checked={ticks.has(id)} onChange={() => ticks.toggle(id)} /></td>
}

export function BulkBar({ ticks, children }: { ticks: Ticks; children: ReactNode }) {
  if (ticks.chosen.length === 0) return null
  return (
    <div role="region" aria-label={t('web.bulk.selected', { count: ticks.chosen.length })} className="sticky bottom-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border bg-white px-4 py-3 text-sm shadow-xl">
      <strong className="me-auto">{t('web.bulk.selected', { count: ticks.chosen.length })}</strong>
      {children}
      <button className="icon-button" aria-label={t('web.bulk.clear')} title={t('web.bulk.clear')} onClick={ticks.clear}><X className="size-4" aria-hidden="true" /></button>
    </div>
  )
}

/** Does the same thing to each row, one after the other, and says what went through and what did not (with the server's reason). */
export async function each<T>(rows: T[], name: (row: T) => string, act: (row: T) => Promise<unknown>, reason: (e: unknown) => string) {
  const failed: string[] = []
  for (const row of rows) {
    try {
      await act(row)
    } catch (e) {
      failed.push(`${name(row)} (${reason(e)})`)
    }
  }
  return { done: rows.length - failed.length, failed }
}

export function BulkResult({ result }: { result: { done: number; failed: string[] } }) {
  return (
    <div className="tile space-y-1 text-sm">
      <p role="status" className="text-green-800">{t('web.bulk.done', { count: result.done })}</p>
      {result.failed.length > 0 && <p role="alert" className="text-red-700">{t('web.bulk.failed', { names: result.failed.join(' · ') })}</p>}
    </div>
  )
}
