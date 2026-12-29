import { useCallback, useState } from 'react'
import { documentPageSize } from '../api/admin.ts'
import { useAction, useLoad } from './useLoad.ts'

/** A list that the server gives page by page, the newest first. Older pages belong to the first page they follow: another filter or a reload starts again. */
export function usePages<T extends { seq: number }>(load: (before?: number) => Promise<T[]>, size = documentPageSize) {
  const first = useLoad(useCallback(() => load(), [load]))
  const [older, setOlder] = useState<{ of: T[] | null; rows: T[]; full: boolean }>({ of: null, rows: [], full: true })
  const action = useAction()
  const mine = older.of === first.data ? older : { rows: [], full: true }
  const rows = [...(first.data ?? []), ...mine.rows]
  const next = async () => {
    const of = first.data
    const got = await action.run(() => load(rows[rows.length - 1]!.seq))
    if (got) setOlder({ of, rows: [...mine.rows, ...got], full: got.length === size })
  }
  return { first, rows, more: mine.full && rows.length >= size, busy: action.busy, error: action.error, next }
}
