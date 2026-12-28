import { useState, type ReactNode } from 'react'
import { SquareCheckBig } from 'lucide-react'
import { errorMessage } from '../api/admin.ts'
import { t } from '../i18n.ts'

/** The ticked rows of a table. Only rows that are on the screen count: a row that a filter or a reload took away is no longer ticked. */
export function useSelection(ids: string[]) {
  const [marked, setMarked] = useState<string[]>([])
  const ticked = ids.filter((id) => marked.includes(id))
  return {
    ticked,
    has: (id: string) => ticked.includes(id),
    toggle: (id: string) => setMarked(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]),
    set: setMarked,
    clear: () => setMarked([]),
  }
}

/** The box in the heading: ticks every row on the screen, or none; a dash when some are ticked. */
export function SelectAll({ ids, ticked, onChange }: { ids: string[]; ticked: string[]; onChange: (ids: string[]) => void }) {
  const all = ids.length > 0 && ids.every((id) => ticked.includes(id))
  return <input type="checkbox" aria-label={t('web.bulk.all')} checked={all} ref={(el) => { if (el) el.indeterminate = ticked.length > 0 && !all }} onChange={() => onChange(all ? [] : ids)} />
}

export function BulkBar({ count, onClear, children }: { count: number; onClear: () => void; children: ReactNode }) {
  if (count === 0) return null
  return (
    <div role="group" aria-label={t('web.bulk.title')} className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-4 py-2.5 text-sm shadow-lg">
      <span className="me-auto flex items-center gap-2 font-semibold text-brand-800"><SquareCheckBig className="size-4" aria-hidden="true" />{t('web.bulk.count', { count })}</span>
      {children}
      <button className="tool-button" onClick={onClear}>{t('web.bulk.clear')}</button>
    </div>
  )
}

/** The server has no call for many records, so they go one after the other. What failed is given back with its reason, the rest is done. */
export async function runEach<T>(rows: T[], name: (row: T) => string, action: (row: T) => Promise<unknown>): Promise<{ done: number; failed: { row: T; text: string }[] }> {
  const failed: { row: T; text: string }[] = []
  for (const row of rows) {
    try {
      await action(row)
    } catch (e) {
      failed.push({ row, text: `${name(row)}: ${errorMessage(e)}` })
    }
  }
  return { done: rows.length - failed.length, failed }
}

export interface BulkResult { done: number; problems: string[] }
export function BulkResultNote({ result }: { result: BulkResult | null }) {
  if (!result) return null
  return (
    <>
      {result.done > 0 && <p role="status" className="tile text-sm text-green-800">{t('web.bulk.done', { count: result.done })}</p>}
      {result.problems.length > 0 && (
        <div role="alert" className="tile text-sm text-red-700">
          <p>{t('web.bulk.failed', { count: result.problems.length })}</p>
          <ul className="list-disc ps-5">{result.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
    </>
  )
}
