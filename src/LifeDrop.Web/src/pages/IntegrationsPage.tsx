import { useCallback, useState } from 'react'
import type { AdminApi, Me } from '../api/admin.ts'
import { Badge } from '../components/Badge.tsx'
import { Block, DeadFields, EmptyTable, NotYet, OpenForm, PlannedForm, PlannedHead } from '../components/Planned.tsx'
import { forms, type FormDef } from '../components/plannedForms.ts'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { WhatsAppState } from './SystemSettingsPage.tsx'

// Where a file can be brought in or taken out today; each opens its own page, where the same permissions apply.
const exchange: { page: string; text: TextKey }[] = [
  { page: 'customers', text: 'web.soon.exCustomers' }, { page: 'catalog', text: 'web.soon.importProducts' }, { page: 'places', text: 'web.soon.exPlaces' }, { page: 'orders', text: 'web.soon.exOrders' }, { page: 'reports', text: 'web.soon.exReports' },
]

// Integrations (design guide 4.28), under Settings (owner rule 2026-12-28). Real today: the WhatsApp state, the phones that send a position now, and the pages with a CSV import or export.
export function IntegrationsPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [form, setForm] = useState<FormDef | null>(null)
  const map = pages.includes('map')
  const live = useLoad(useCallback(async () => (map ? admin.liveMap() : null), [admin, map]))
  const files = exchange.filter((x) => pages.includes(x.page))
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.integrations')} missing={t('web.soon.integrations')} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Block title={t('web.soon.setMessages')} hint={t('web.soon.waHint')} end={<WhatsAppState admin={admin} me={me} />}>
          <DeadFields label={t('web.soon.setMessages')} fields={[{ label: 'web.soon.senderNumber' }, { label: 'web.soon.smsProvider', kind: 'select' }]} />
          <div className="flex flex-wrap items-center gap-3">{pages.includes('marketing') && <button className="tool-button text-sm" onClick={() => onOpen('marketing')}>{t('web.tab.marketing')}</button>}<NotYet labels={[t('web.soon.testMessage')]} /></div>
        </Block>
        <Block title={t('web.soon.gpsPhones')} hint={t('web.soon.gpsHint')} end={live.data && <Badge tone={live.data.some((e) => e.isLive) ? 'good' : 'neutral'}>{t('web.soon.phonesLive', { count: live.data.filter((e) => e.isLive).length })}</Badge>}>
          {live.error && <p role="alert" className="text-sm text-red-700">{live.error}</p>}
          <DeadFields label={t('web.soon.gpsPhones')} fields={[{ label: 'web.soon.pingEvery', kind: 'select' }, { label: 'web.soon.vehicleTracker', kind: 'select' }]} />
          <div className="flex flex-wrap items-center gap-3">{map && <button className="tool-button text-sm" onClick={() => onOpen('map')}>{t('web.tab.map')}</button>}<NotYet labels={[t('web.places.save')]} reason={t('web.soon.noSave')} /></div>
        </Block>
        <Block title={t('web.soon.payGateways')} hint={t('web.soon.payGatewaysHint')}>
          <ul className="space-y-2">{['ZainCash', 'FastPay', 'QiCard', t('web.soon.bankFeed')].map((x) => <li key={x} className="tile flex items-center justify-between gap-3 text-sm"><span className="font-medium">{x}</span><Badge>{t('web.soon.notConnected')}</Badge></li>)}</ul>
          <NotYet labels={[t('web.soon.connect')]} />
        </Block>
        <Block title={t('web.soon.files')} hint={t('web.soon.filesHint')}>
          <ul className="space-y-2">{files.map((x) => <li key={x.page} className="tile flex items-center justify-between gap-3 text-sm"><span>{t(x.text)}</span><button className="tool-button shrink-0" onClick={() => onOpen(x.page)}>{t(`web.tab.${x.page}` as TextKey)}</button></li>)}</ul>
          <NotYet labels={[t('web.soon.importBalances')]} />
        </Block>
      </div>
      <Block title={t('web.soon.apiKeys')} hint={t('web.soon.apiKeysHint')} end={<div className="flex flex-wrap gap-2 text-sm"><OpenForm form={forms.apiKey} onOpen={setForm} /><OpenForm form={forms.webhook} onOpen={setForm} /></div>}>
        <EmptyTable label={t('web.soon.apiKeys')} columns={['web.soon.integrationName', 'web.soon.endpoint', 'web.soon.scopes', 'web.payments.status']} />
      </Block>
      {form && <PlannedForm form={form} onClose={() => setForm(null)} />}
    </section>
  )
}
