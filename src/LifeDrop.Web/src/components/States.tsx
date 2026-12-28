import type { ReactNode } from 'react'
import { CircleAlert, Inbox, Lock, RotateCw, WifiOff } from 'lucide-react'
import { t } from '../i18n.ts'
import type { Problem } from './useLoad.ts'

// The states of a list that are not rows (plan step 5.144): loading, nothing there, no permission, and a failure with a way to try again. One look on every page.
function Box({ icon: Icon, tone = 'text-slate-500 bg-slate-100', title, children }: { icon: typeof Inbox; tone?: string; title: string; children?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-center gap-3 px-6 py-10 text-center text-sm">
      <span className={`grid size-12 place-items-center rounded-full ${tone}`}><Icon className="size-6" strokeWidth={1.75} aria-hidden="true" /></span>
      <p className="text-base font-semibold">{title}</p>
      {children}
    </div>
  )
}

/** Nothing there; `children` can offer the next step (add one, clear the filters). */
export function Empty({ text, children }: { text: string; children?: ReactNode }) {
  return <Box icon={Inbox} title={text}>{children}</Box>
}

export function Skeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label={t('web.state.loading')} className="panel space-y-3 p-5">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-5 animate-pulse rounded bg-slate-200" style={{ width: `${95 - ((i * 17) % 40)}%` }} />)}
    </div>
  )
}

export function Forbidden() {
  return <Box icon={Lock} title={t('web.state.forbiddenTitle')} tone="bg-amber-100 text-amber-800"><p role="alert" className="text-slate-600">{t('web.state.forbiddenHint')}</p></Box>
}

interface Load<T> { data: T | null; error: string | null; problem: Problem | null; reload: () => void }

/** Shows what `load` brought: the skeleton until the first answer, then the rows, the empty text, or what went wrong. Rows that are already there stay when a later try fails. */
export function Loaded<T>({ load, none, empty, action, children }: { load: Load<T>; none?: string; empty?: (data: T) => boolean; action?: ReactNode; children: (data: T) => ReactNode }) {
  const { data, error, problem, reload } = load
  if (data === null && error === null) return <Skeleton />
  const retry = <button type="button" className="tool-button" onClick={reload}><RotateCw className="size-4" aria-hidden="true" />{t('web.state.retry')}</button>
  if (data === null) {
    if (problem === 'forbidden') return <Box icon={Lock} title={t('web.state.forbiddenTitle')} tone="bg-amber-100 text-amber-800"><p role="alert" className="text-slate-600">{error}</p><p className="text-slate-600">{t('web.state.forbiddenHint')}</p></Box>
    return <Box icon={problem === 'offline' ? WifiOff : CircleAlert} tone="bg-red-100 text-red-700" title={t(problem === 'offline' ? 'web.state.offlineTitle' : 'web.state.errorTitle')}><p role="alert" className="text-slate-600">{error}</p>{retry}</Box>
  }
  return (
    <>
      {error && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-red-100 px-4 py-3 text-sm text-red-700"><CircleAlert className="size-4 shrink-0" aria-hidden="true" /><p className="flex-1"><span role="alert">{error}</span> {t('web.state.staleHint')}</p>{retry}</div>}
      {(empty ? empty(data) : Array.isArray(data) && data.length === 0) ? <Empty text={none ?? t('web.reports.none')}>{action}</Empty> : children(data)}
    </>
  )
}

/** The same states above a table that the page draws itself: nothing at all once there are rows. */
export function ListState<T>({ load, none, children }: { load: Load<T[]>; none: string; children?: ReactNode }) {
  return <Loaded load={load} none={none} action={children}>{() => null}</Loaded>
}
