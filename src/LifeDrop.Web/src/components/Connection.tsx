import { useSyncExternalStore } from 'react'
import { WifiOff } from 'lucide-react'
import type { ApiClient } from '../api/client.ts'
import { t } from '../i18n.ts'
import { iraqTime } from './when.ts'

const time = iraqTime('medium')

// "Synced" in the top bar (plan step 5.144): green while the server answers, red when the last request got no answer. It only tells what real requests saw;
// pressing it asks the server again.
export function Connection({ api }: { api: ApiClient }) {
  const online = useSyncExternalStore((changed) => api.onConnection(changed), () => api.connection.online)
  if (online === null) return null
  const ask = () => void api.request('/me').catch(() => {})
  const at = api.connection.answeredAt
  if (!online)
    return (
      <button className="flex items-center gap-1.5 rounded-full bg-red-100 px-2.5 py-1.5 text-xs font-semibold text-red-700" aria-label={t('web.sync.retry')} title={t('web.sync.retry')} onClick={ask}>
        <WifiOff className="size-3.5" aria-hidden="true" /><span role="status" className="max-md:sr-only">{t('web.sync.off')}</span>
      </button>
    )
  return (
    <button className="flex items-center gap-1.5 rounded-full px-2 py-1.5 text-xs font-medium text-slate-600 max-sm:hidden" title={at ? t('web.sync.last', { time: time.format(at) }) : undefined} onClick={ask}>
      <span className="size-2 rounded-full bg-emerald-600" aria-hidden="true" />{t('web.sync.on')}
    </button>
  )
}
