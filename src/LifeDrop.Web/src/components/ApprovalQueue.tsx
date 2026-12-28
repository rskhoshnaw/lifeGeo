import { useState } from 'react'
import type { AdminApi, Me } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { Modal } from './Modal.tsx'
import { useApprovals, type ApprovalItem } from './useApprovals.ts'
import { useAction } from './useLoad.ts'

const shownItems = 5

// What waits for this manager's decision. A payment and a new customer are approved here, after a confirmation; a return is decided on its page,
// because it needs the lines and where the goods go. The same permissions as on those pages; the server checks them again.
export function ApprovalQueue({ admin, me, pages, version, onOpen }: { admin: AdminApi; me: Me; pages: string[]; version: number; onOpen: (id: string) => void }) {
  const { load, allowed } = useApprovals(admin, me, pages, version)
  const [asking, setAsking] = useState<ApprovalItem | null>(null)
  const action = useAction(() => {
    setAsking(null)
    load.reload()
  })
  if (!allowed) return null
  const items = load.data?.items ?? []
  return (
    <article className="panel flex flex-col gap-4 p-6" aria-label={t('web.dash.approvals')}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">{t('web.dash.approvals')}</h3>
          <p className="text-sm text-slate-600">{t('web.dash.approvalsHint')}</p>
        </div>
        {items.length > 0 && <Badge tone="warn">{items.length}{load.data?.more ? '+' : ''}</Badge>}
      </div>
      {load.error && <p role="alert" className="text-sm text-red-700">{load.error}</p>}
      {load.data && items.length === 0 && <p className="text-sm text-slate-600">{t('web.dash.nothingWaits')}</p>}
      <ul className="space-y-2">
        {items.slice(0, shownItems).map((item) => (
          <li key={item.key} className="tile flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate font-semibold"><bdi>{item.title}</bdi></div>
              <div className="truncate text-xs text-slate-600">{item.detail}</div>
            </div>
            {item.approve
              ? <button className="shrink-0 bg-brand-700 px-3 py-1 text-sm text-white" aria-label={`${t('web.action.approve')}: ${item.title}`} onClick={() => setAsking(item)}>{t('web.action.approve')}</button>
              : <button className="shrink-0 border px-3 py-1 text-sm" aria-label={`${t('web.dash.review')}: ${item.title}`} onClick={() => onOpen(item.page)}>{t('web.dash.review')}</button>}
          </li>
        ))}
      </ul>
      {items.length > shownItems && (
        <div className="flex flex-wrap gap-4 text-sm">
          {[...new Set(items.map((i) => i.page))].map((page) => <button key={page} className="text-brand-700 underline underline-offset-4" onClick={() => onOpen(page)}>{t(`web.tab.${page}`)}</button>)}
        </div>
      )}
      {asking && <ConfirmApproval item={asking} busy={action.busy} error={action.error} onClose={() => setAsking(null)} onApprove={() => void action.run(asking.approve!)} />}
    </article>
  )
}

/** The question before something is approved. */
export function ConfirmApproval({ item, busy, error, onClose, onApprove }: { item: ApprovalItem; busy: boolean; error: string | null; onClose: () => void; onApprove: () => void }) {
  return (
    <Modal label={t('web.dash.confirmApprove')} onClose={onClose}>
      <div className="space-y-4 p-6">
        <h2>{t('web.dash.confirmApprove')}</h2>
        <div className="tile"><div className="font-semibold"><bdi>{item.title}</bdi></div><div className="text-sm text-slate-600">{item.detail}</div></div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="border px-4 py-2" onClick={onClose}>{t('web.dash.cancel')}</button>
          <button className="bg-brand-700 px-4 py-2 text-white" disabled={busy} onClick={onApprove}>{t('web.action.approve')}</button>
        </div>
      </div>
    </Modal>
  )
}
