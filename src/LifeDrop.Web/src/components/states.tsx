import type { ReactNode } from 'react'
import { Inbox, LockKeyhole, WifiOff } from 'lucide-react'
import { t } from '../i18n.ts'
import type { LoadProblem } from './useLoad.ts'

// The states a list or a page can be in besides "here are the rows" (plan step 5.144, design guide 4.24): nothing here, no access, loading, no connection.

function Notice({ icon, tone = 'bg-slate-200 text-slate-600', alert = false, title, children }: { icon: ReactNode; tone?: string; alert?: boolean; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="panel flex flex-col items-center gap-3 px-6 py-10 text-center text-sm">
      <span className={`grid size-12 place-items-center rounded-full ${tone}`}>{icon}</span>
      <p role={alert ? 'alert' : undefined} className="max-w-md text-slate-700">{title}</p>
      {children}
    </div>
  )
}

/** Nothing to show. The button takes away what hides the rows (a filter), or makes the first one. */
export function EmptyState({ text, action }: { text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <Notice icon={<Inbox className="size-6" aria-hidden="true" />} title={text}>
      {action && <button className="tool-button" onClick={action.onClick}>{action.label}</button>}
    </Notice>
  )
}

/** The server refused the reader. The role decides, so the text says whom to ask; there is no request for access in the system. */
export function NoAccess({ text = t('web.error.forbidden') }: { text?: string }) {
  return (
    <Notice icon={<LockKeyhole className="size-6" aria-hidden="true" />} tone="bg-red-100 text-red-700" alert title={text}>
      <p className="text-slate-600">{t('web.state.noAccessHint')}</p>
    </Notice>
  )
}

/** A read that failed, with a button that reads again. */
export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="tile flex flex-wrap items-center gap-3 text-sm">
      <WifiOff className="size-5 shrink-0 text-red-700" aria-hidden="true" />
      <p role="alert" className="min-w-0 flex-1 text-red-700">{message}</p>
      <button className="tool-button" onClick={onRetry}>{t('web.state.retry')}</button>
    </div>
  )
}

/** Grey bars in the shape of a list while the first answer is on its way. */
export function Skeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div aria-busy="true" className="panel space-y-3 p-4">
      <span className="sr-only">{t('web.state.loading')}</span>
      {Array.from({ length: rows }, (_, i) => <div key={i} aria-hidden="true" className={`h-9 animate-pulse rounded-md bg-slate-200 ${i === 0 ? 'w-1/2' : ''}`} />)}
    </div>
  )
}

/** The state of one `useLoad` list; nothing when there are rows to show. */
export function LoadState({ load, empty, action }: {
  load: { data: unknown; error: string | null; problem: LoadProblem | null; reload: () => void }
  empty?: string
  action?: { label: string; onClick: () => void }
}) {
  if (load.error) return load.problem === 'forbidden' ? <NoAccess text={load.error} /> : <LoadFailed message={load.error} onRetry={load.reload} />
  if (load.data === null || load.data === undefined) return <Skeleton />
  return Array.isArray(load.data) && load.data.length === 0 && empty ? <EmptyState text={empty} action={action} /> : null
}
