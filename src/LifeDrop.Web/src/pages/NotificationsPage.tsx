import { useCallback, useState } from 'react'
import { ArrowLeftRight, BadgeCheck, CheckCheck, MapPinOff, MessageSquareText, Send, SlidersHorizontal, Store, Undo2, type LucideIcon } from 'lucide-react'
import { AdminApi, can, Permissions, type Me, type Notification } from '../api/admin.ts'
import { Badge } from '../components/Badge.tsx'
import { BroadcastForm } from '../components/BroadcastForm.tsx'
import { NotificationChoices } from '../components/NotificationChoices.tsx'
import { FormModal, Modal } from '../components/Modal.tsx'
import { PageHead } from '../components/PageHead.tsx'
import { EmptyState, LoadState } from '../components/states.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { TelegramCard } from '../components/TelegramCard.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { t, type TextKey } from '../i18n.ts'
import { customerFileHash } from './CustomerFilePage.tsx'

const when = iraqTime()

type Part = 'customers' | 'goods' | 'field' | 'messages'
const parts: { id: Part; label: TextKey }[] = [
  { id: 'customers', label: 'web.notifications.catCustomers' },
  { id: 'goods', label: 'web.notifications.catGoods' },
  { id: 'field', label: 'web.notifications.catField' },
  { id: 'messages', label: 'web.notifications.catMessages' },
]
interface Look { part: Part; icon: LucideIcon; well: string; page: string | null }
const goods = { part: 'goods', well: 'bg-amber-100 text-amber-800' } as const
// The part of the list a message belongs to, its picture, and the page where the reader can act on it.
function lookOf(kind: Notification['kind']): Look {
  if (kind.startsWith('return.')) return { ...goods, icon: Undo2, page: 'returns' }
  if (kind.startsWith('transfer.')) return { ...goods, icon: ArrowLeftRight, page: 'transfers' }
  if (kind === 'tracking.stopped' || kind === 'team.shift_stopped') return { part: 'field', icon: MapPinOff, well: 'bg-red-100 text-red-700', page: kind === 'team.shift_stopped' ? 'map' : null }
  if (kind.startsWith('customer.')) return { part: 'customers', icon: Store, well: 'bg-brand-50 text-brand-800', page: 'customers' }
  if (kind.startsWith('approval.')) return { part: 'messages', icon: BadgeCheck, well: 'bg-brand-50 text-brand-800', page: 'approvals' }
  return { part: 'messages', icon: MessageSquareText, well: 'bg-blue-100 text-blue-700', page: kind === 'feedback.new' ? 'feedback' : null }
}

// The signed-in user's messages (plan step 1.23-c; layout of step 5.144): who changed which customer of the user's area. Everybody sees only
// their own. Reading a message does not change the customer; it only clears the unread count. `pages`: the pages this user may open; a message links only to those.
export function NotificationsPage({ admin, me, onChanged, pages, onOpen }: { admin: AdminApi; me: Me; onChanged: () => void; pages: string[]; onOpen: (id: string) => void }) {
  const list = useLoad(useCallback(() => admin.notifications(), [admin]))
  const action = useAction(() => {
    list.reload()
    onChanged()
  })
  const [tab, setTab] = useState<'all' | 'unread' | Part>('all')
  const [dialog, setWindow] = useState<'send' | 'preferences' | null>(null)
  const items = list.data ?? []
  const inTab = (id: string, n: Notification) => id === 'all' || (id === 'unread' ? n.readAt === null : lookOf(n.kind).part === id)
  const shown = items.filter((n) => inTab(tab, n))
  const unread = items.filter((n) => n.readAt === null).length
  const text = (n: Notification) =>
    n.kind === 'tracking.stopped'
      ? t('app.push.trackingStopped')
      : n.kind === 'return.new' || n.kind === 'return.decided'
      ? t(n.kind === 'return.new' ? 'web.notifications.returnNew' : 'web.notifications.returnDecided', { actor: n.actorEmail ?? t('web.notifications.someone') })
      : n.kind === 'transfer.sent' || n.kind === 'transfer.received' || n.kind === 'transfer.cancelled'
      ? t(n.kind === 'transfer.sent' ? 'web.notifications.transferSent' : n.kind === 'transfer.received' ? 'web.notifications.transferReceived' : 'web.notifications.transferCancelled', { actor: n.actorEmail ?? t('web.notifications.someone') })
      : n.kind === 'approval.new' || n.kind === 'approval.decided'
      ? t(n.kind === 'approval.new' ? 'web.notifications.approvalNew' : 'web.notifications.approvalDecided', { actor: n.actorEmail ?? t('web.notifications.someone') })
      : n.kind === 'customer.owner_changed'
      ? t('web.notifications.ownerChanged', { count: n.entityId, actor: n.actorEmail ?? t('web.notifications.someone') })
      : n.kind === 'team.shift_stopped'
      ? t('web.notifications.teamStopped', { actor: n.actorEmail ?? t('web.notifications.someone') })
      : n.kind === 'feedback.new' || n.kind === 'feedback.reply'
      ? t(n.kind === 'feedback.new' ? 'web.notifications.feedbackNew' : 'web.notifications.feedbackReply', { actor: n.actorEmail ?? t('web.notifications.someone') })
      : n.kind === 'manager.message'
      ? t('web.notifications.fromManager', { actor: n.actorEmail ?? t('web.notifications.someone'), text: n.entityId })
      : t(n.kind === 'customer.location_changed' ? 'web.notifications.locationChanged' : 'web.notifications.profileChanged', {
      actor: n.actorEmail ?? t('web.notifications.someone'),
      customer: n.customerCode ? `${n.customerCode}${n.customerName ? ` · ${n.customerName}` : ''}` : t('web.notifications.aCustomer'),
    })

  // What can be done from a message: the customer's file, or the page where the return, the transfer or the feedback is decided.
  const target = (n: Notification): { label: string; run: () => void } | null => {
    const { page } = lookOf(n.kind)
    if (!page || !pages.includes(page)) return null
    if (n.kind === 'customer.profile_changed' || n.kind === 'customer.location_changed') return can(me, ...Permissions.customers) ? { label: t('web.notifications.openCustomer'), run: () => { window.location.hash = customerFileHash(n.entityId) } } : null
    return { label: t('web.notifications.openPage', { page: t(`web.tab.${page}` as TextKey) }), run: () => onOpen(page) }
  }

  return (
    <section className="mx-auto max-w-5xl space-y-5 p-4 text-sm lg:p-6">
      <PageHead title={t('web.notifications.title')} note={t('web.notifications.note')} badge={unread > 0 && <Badge tone="bad">{t('web.notifications.unreadBadge', { count: unread })}</Badge>}>
        {unread > 0 && (
          <button className="tool-button" disabled={action.busy} onClick={() => void action.run(() => admin.markAllRead())}><CheckCheck className="size-4" aria-hidden="true" />{t('web.notifications.markAllRead')}</button>
        )}
        <button className="tool-button" onClick={() => setWindow('preferences')}><SlidersHorizontal className="size-4" aria-hidden="true" />{t('web.notifications.preferences')}</button>
        {can(me, ...Permissions.sendMessages) && <button className="tool-button bg-brand-700" onClick={() => setWindow('send')}><Send className="size-4" aria-hidden="true" />{t('web.broadcast.title')}</button>}
      </PageHead>
      {dialog === 'send' && <FormModal title={t('web.broadcast.title')} wide onClose={() => setWindow(null)}><BroadcastForm admin={admin} /></FormModal>}
      {dialog === 'preferences' && (
        <Modal label={t('web.notifications.preferences')} title={t('web.notifications.preferences')} onClose={() => setWindow(null)}>
          <div className="space-y-4 p-5 text-sm"><p className="text-slate-600">{t('web.notifications.preferencesNote')}</p><TelegramCard admin={admin} /><NotificationChoices admin={admin} /></div>
        </Modal>
      )}
      <Tabs name="notifications" label={t('web.notifications.title')} value={tab} onChange={(id) => setTab(id as typeof tab)} items={[
        { id: 'all', label: t('web.notifications.all'), count: list.data ? items.length : undefined },
        { id: 'unread', label: t('web.notifications.unreadTab'), count: list.data ? unread : undefined },
        ...parts.map((p) => ({ id: p.id, label: t(p.label), count: list.data ? items.filter((n) => inTab(p.id, n)).length : undefined })),
      ]} />
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <TabPanel name="notifications" id={tab} active className="space-y-3">
        <LoadState load={list} empty={t('web.notifications.none')} />
        {items.length > 0 && shown.length === 0 && <EmptyState text={t('web.notifications.noneHere')} />}
        <ul className="space-y-2.5">
          {shown.map((n) => {
            const { icon: Icon, well } = lookOf(n.kind)
            const isNew = n.readAt === null
            const go = target(n)
            return (
              <li key={n.id} className={`panel flex flex-wrap items-center gap-x-4 gap-y-3 border-s-4 p-4 ${isNew ? 'border-s-brand-700' : 'border-s-transparent'}`}>
                <span className={`grid size-10 shrink-0 place-items-center rounded-full ${well}`}><Icon className="size-5" strokeWidth={1.75} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1 basis-56">
                  <p className={isNew ? 'font-semibold' : 'text-slate-600'}>{text(n)}{isNew && <span className="ms-2 inline-block size-2 rounded-full bg-brand-700" role="img" aria-label={t('web.notifications.isUnread')} />}</p>
                  <time className="text-xs text-slate-600" dateTime={n.createdAt}>{when.format(new Date(n.createdAt))}</time>
                </div>
                <div className="flex flex-wrap gap-2">
                  {go && <button className="tool-button" onClick={go.run}>{go.label}</button>}
                  {isNew && <button className="tool-button" disabled={action.busy} onClick={() => void action.run(() => admin.markRead(n.id))}>{t('web.notifications.markRead')}</button>}
                </div>
              </li>
            )
          })}
        </ul>
      </TabPanel>
    </section>
  )
}
