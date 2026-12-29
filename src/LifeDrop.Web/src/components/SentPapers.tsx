import { useCallback } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Badge } from './Badge.tsx'
import { Block } from './Planned.tsx'
import { MoreRows } from './purchaseParts.tsx'
import { shareState } from './SendPaper.tsx'
import { LoadState } from './states.tsx'
import { useAction } from './useLoad.ts'
import { usePages } from './usePages.ts'
import { iraqTime } from './when.ts'

const when = iraqTime()

/** Every paper that was sent: to whom, by whom, whether its link was opened, and closing that link. */
export function SentPapers({ admin }: { admin: AdminApi }) {
  const list = usePages(useCallback((before?: number) => admin.documentShares(before), [admin]))
  const action = useAction(list.first.reload)
  async function close(id: string, name: string) {
    if (await ask({ title: `${t('web.paper.close')} · ${name}`, text: t('web.paper.closeText'), confirm: t('web.paper.close'), danger: true, fields: [] })) void action.run(() => admin.closeDocumentShare(id))
  }
  return (
    <Block title={t('web.paper.sent')} hint={t('web.paper.sentHint')}>
      <LoadState load={list.first} empty={t('web.paper.noneSent')} />
      {list.rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.paper.sent')}>
          <thead><tr><th>{t('web.soon.document')}</th><th>{t('web.soon.sentTo')}</th><th>{t('web.paper.link')}</th><th>{t('web.paper.opened')}</th><th>{t('web.audit.actor')}</th><th /></tr></thead>
          <tbody>{list.rows.map((s) => {
            const state = shareState(s)
            return (
              <tr key={s.id}>
                <td><span className="font-medium">{s.title}</span> <bdi dir="ltr" className="whitespace-nowrap">{s.number}</bdi></td>
                <td>{s.sentTo ? <bdi dir="ltr">{s.sentTo}</bdi> : '—'}<span className="block text-slate-600">{t(`web.paper.channel.${s.channel}`)}</span></td>
                <td><Badge tone={state === 'open' ? 'good' : 'neutral'}>{t(`web.paper.state.${state}`)}</Badge>{state === 'open' && <span className="block whitespace-nowrap text-slate-600">{t('web.paper.until', { date: when.format(new Date(s.expiresAt)) })}</span>}</td>
                <td>{s.opened > 0 ? <>{t('web.paper.times', { count: s.opened })}<span className="block text-slate-600">{when.format(new Date(s.lastOpenedAt!))}</span></> : t('web.paper.notOpened')}</td>
                <td><bdi dir="ltr">{s.sentBy ?? '—'}</bdi><span className="block whitespace-nowrap text-slate-600">{when.format(new Date(s.sentAt))}</span></td>
                <td>{state === 'open' && <button type="button" className="tool-button" disabled={action.busy} aria-label={`${t('web.paper.close')} ${s.number}`} onClick={() => void close(s.id, `${s.title} ${s.number}`)}>{t('web.paper.close')}</button>}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      <MoreRows list={list} />
    </Block>
  )
}
