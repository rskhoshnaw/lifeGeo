import { useSyncExternalStore } from 'react'
import { WifiOff } from 'lucide-react'
import type { ApiClient } from '../api/client.ts'
import { t } from '../i18n.ts'

export type ConnectionSource = Pick<ApiClient, 'connection' | 'onConnection'>
const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', timeStyle: 'short' })
const useConnection = (source: ConnectionSource) => useSyncExternalStore((notify) => source.onConnection(notify), () => source.connection)

/** "Synced": the last request of the panel reached the server (the panel asks at least every minute). Nothing is shown before the first answer. */
export function SyncedPill({ source, className = '' }: { source: ConnectionSource; className?: string }) {
  const { online, at } = useConnection(source)
  if (online === null) return null
  return (
    <span title={at ? t('web.sync.last', { time: time.format(at) }) : undefined} className={`items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium text-slate-700 ${className}`}>
      <span aria-hidden="true" className={`size-2 rounded-full ${online ? 'bg-green-700' : 'bg-red-700'}`} />
      {t(online ? 'web.sync.ok' : 'web.sync.lost')}
    </span>
  )
}

export function ConnectionBanner({ source, onRetry }: { source: ConnectionSource; onRetry: () => void }) {
  const { online, at } = useConnection(source)
  if (online !== false) return null
  return (
    <div className="mx-auto w-full max-w-[100rem] px-4 pt-4 lg:px-6">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-red-700 bg-red-100 px-4 py-2.5 text-sm text-red-700">
        <WifiOff className="size-5 shrink-0" aria-hidden="true" />
        <p role="alert" className="min-w-0 flex-1">{t('web.sync.banner')}{at ? ` ${t('web.sync.last', { time: time.format(at) })}` : ''}</p>
        <button className="tool-button" onClick={onRetry}>{t('web.state.retry')}</button>
      </div>
    </div>
  )
}
