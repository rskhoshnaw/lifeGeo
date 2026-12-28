import { useCallback, useState, type ReactNode } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, CreditCard, KeyRound, Landmark, MapPinned, MessageCircle, MessageSquare, Plus, Send, type LucideIcon } from 'lucide-react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { Badge } from '../components/Badge.tsx'
import { word } from '../components/figures.ts'
import { Block, SoonBadge, SoonButton, SoonHead, SoonTable } from '../components/Planned.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { TelegramCard } from '../components/TelegramCard.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

const tabs = ['messages', 'gps', 'bank', 'files', 'developers']
const text = (id: string) => t(`web.integrations.${id}` as TextKey)
// The pages where files come in and go out today.
const incoming = [['customers', 'inCustomers'], ['places', 'inPlaces']] as const
const outgoing = [['customers', 'outCustomers'], ['warehouses', 'outStock'], ['orders', 'outOrders'], ['cash', 'outCash'], ['reports', 'outReports']] as const

function Service({ icon: Icon, title, hint, state, children }: { icon: LucideIcon; title: string; hint: string; state: ReactNode; children?: ReactNode }) {
  return (
    <article className="panel flex min-w-0 flex-col gap-3 p-5" aria-label={title}>
      <div className="flex items-start justify-between gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Icon className="size-5" aria-hidden="true" /></span>{state}</div>
      <h3 className="font-semibold">{title}</h3>
      <p className="text-sm text-slate-600">{hint}</p>
      {children && <div className="mt-auto flex flex-wrap gap-2 pt-2">{children}</div>}
    </article>
  )
}

// Connections to other systems (design guide 4.28). Real: the WhatsApp API and Telegram states, the phones on shift, and the pages that import and export files.
export function IntegrationsPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState('messages')
  const marketing = can(me, ...Permissions.useMarketing)
  const map = pages.includes('map')
  const whatsApp = useLoad(useCallback(async () => (marketing ? admin.marketingStatus() : null), [admin, marketing]))
  const live = useLoad(useCallback(async () => (map ? admin.liveMap() : null), [admin, map]))
  const go = (id: string, label: string) => pages.includes(id) && <button className="tool-button" onClick={() => onOpen(id)}>{label}</button>
  const files = (list: readonly (readonly [string, string])[]) => <ul className="space-y-2">{list.map(([id, key]) => <li key={key} className="tile flex flex-wrap items-center justify-between gap-3 text-sm"><span>{text(key)}</span>{go(id, text('openPage')) || <span className="text-slate-600">{t('web.c360.noAccess')}</span>}</li>)}</ul>
  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.integrations')} hint={text('hint')} missing={text('missing')} />
      <Tabs name="integrations" label={t('web.tab.integrations')} value={tab} onChange={setTab} items={tabs.map((id) => ({ id, label: text(id) }))} />
      <TabPanel name="integrations" id="messages" active={tab === 'messages'} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Service icon={MessageCircle} title="WhatsApp" hint={text('whatsappHint')} state={whatsApp.data ? <Badge tone={whatsApp.data.whatsAppApi ? 'good' : 'neutral'}>{text(whatsApp.data.whatsAppApi ? 'on' : 'off')}</Badge> : <span className="text-sm text-slate-600">{marketing ? (whatsApp.error ?? '…') : t('web.c360.noAccess')}</span>}>{go('marketing', t('web.tab.marketing'))}</Service>
          <Service icon={MessageSquare} title="SMS" hint={text('smsHint')} state={<SoonBadge />}><SoonButton label={text('connect')} /></Service>
        </div>
        {tab === 'messages' && <Block title="Telegram" hint={text('telegramHint')} end={<Send className="size-5 text-slate-500" aria-hidden="true" />}><TelegramCard admin={admin} /></Block>}
      </TabPanel>
      <TabPanel name="integrations" id="gps" active={tab === 'gps'} className="grid gap-4 sm:grid-cols-2">
        <Service icon={MapPinned} title={text('phones')} hint={text('phonesHint')} state={<strong>{live.data ? t('web.integrations.phonesNow', { live: live.data.filter((e) => e.isLive).length, all: live.data.length }) : map ? (live.error ?? '…') : t('web.c360.noAccess')}</strong>}>{go('map', t('web.tab.map'))}{go('devices', t('web.tab.devices'))}</Service>
        <Service icon={MapPinned} title={text('cars')} hint={text('carsHint')} state={<SoonBadge />}><SoonButton label={text('connect')} /></Service>
      </TabPanel>
      <TabPanel name="integrations" id="bank" active={tab === 'bank'} className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Service icon={CreditCard} title={text('gateway')} hint={text('gatewayHint')} state={<SoonBadge />}><SoonButton label={text('connect')} /></Service>
          <Service icon={Landmark} title={text('bankFeed')} hint={text('bankFeedHint')} state={<SoonBadge />}><SoonButton label={text('connect')} /></Service>
        </div>
      </TabPanel>
      <TabPanel name="integrations" id="files" active={tab === 'files'} className="grid items-start gap-6 lg:grid-cols-2">
        <Block title={text('in')} hint={text('inHint')} end={<ArrowDownToLine className="size-5 text-slate-500" aria-hidden="true" />}>{files(incoming)}</Block>
        <Block title={text('out')} hint={text('outHint')} end={<ArrowUpFromLine className="size-5 text-slate-500" aria-hidden="true" />}>{files(outgoing)}</Block>
      </TabPanel>
      <TabPanel name="integrations" id="developers" active={tab === 'developers'} className="space-y-6">
        <Block title={text('keys')} hint={text('keysHint')} end={<SoonButton label={text('newKey')} icon={KeyRound} />}><SoonTable label={text('keys')} heads={['name', 'access', 'lastUsed', 'status'].map(word)} /></Block>
        <Block title={text('hooks')} hint={text('hooksHint')} end={<SoonButton label={text('newHook')} icon={Plus} />}><SoonTable label={text('hooks')} heads={['address', 'event', 'lastSent', 'status'].map(word)} /></Block>
      </TabPanel>
    </section>
  )
}
