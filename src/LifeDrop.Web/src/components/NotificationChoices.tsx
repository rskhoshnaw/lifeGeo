import { useCallback } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { LoadState } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

// One tick for the kinds that belong together, as they are read in the list.
const groups: { text: TextKey; kinds: string[] }[] = [
  { text: 'web.choices.approvals', kinds: ['approval.new', 'approval.decided'] },
  { text: 'web.choices.customers', kinds: ['customer.profile_changed', 'customer.location_changed', 'customer.owner_changed'] },
  { text: 'web.choices.returns', kinds: ['return.new', 'return.decided'] },
  { text: 'web.choices.transfers', kinds: ['transfer.sent', 'transfer.received', 'transfer.cancelled'] },
  { text: 'web.choices.team', kinds: ['team.shift_stopped'] },
  { text: 'web.choices.feedback', kinds: ['feedback.new', 'feedback.reply'] },
]

/** Which messages also come to the phone and Telegram (plan step 5.175). All of them stay in the list of this page. */
export function NotificationChoices({ admin }: { admin: AdminApi }) {
  const choices = useLoad(useCallback(() => admin.notificationChoices(), [admin]))
  const action = useAction(choices.reload)
  const muted = choices.data?.muted ?? []
  const change = (kinds: string[], on: boolean) => void action.run(() => admin.setNotificationChoices(on ? muted.filter((k) => !kinds.includes(k)) : [...new Set([...muted, ...kinds])]))
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">{t('web.choices.title')}</legend>
      <p className="text-slate-600">{t('web.choices.note')}</p>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <LoadState load={choices} />
      {choices.data && groups.map((g) => (
        <label key={g.text} className="tile flex items-center gap-3"><input type="checkbox" disabled={action.busy} checked={!g.kinds.every((k) => muted.includes(k))} onChange={(e) => change(g.kinds, e.target.checked)} />{t(g.text)}</label>
      ))}
      {choices.data && <label className="tile flex items-center gap-3 text-slate-600"><input type="checkbox" checked disabled />{t('web.choices.always')}</label>}
    </fieldset>
  )
}
