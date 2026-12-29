import { useCallback, useState } from 'react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { Badge } from '../components/Badge.tsx'
import { Facts } from '../components/PageHead.tsx'
import { Block, DeadFields, NotYet, PlannedHead, TabbedView } from '../components/Planned.tsx'
import type { FieldDef } from '../components/plannedForms.ts'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { AccountingPart } from './AccountingSettings.tsx'
import { WorkRules } from '../components/WorkRules.tsx'
import { ShiftSettingsForm } from './AlertsPage.tsx'

const tabs: [string, TextKey][] = [['company', 'web.soon.setCompany'], ['currency', 'web.soon.setCurrency'], ['approvals', 'web.approve.rules'], ['invoice', 'web.soon.setInvoice'], ['messages', 'web.soon.setMessages'], ['gps', 'web.soon.setGps']]

/** Settings of the design that the server cannot keep yet. */
function DeadSettings({ title, hint, fields, switches = [] }: { title: TextKey; hint: TextKey; fields?: FieldDef[]; switches?: TextKey[] }) {
  return (
    <Block title={t(title)} hint={t(hint)}>
      {fields && <DeadFields label={t(title)} fields={fields} />}
      {switches.map((s) => <label key={s} className="tile flex items-center gap-3 text-sm"><input type="checkbox" disabled />{t(s)}</label>)}
      <NotYet labels={[t('web.places.save')]} reason={t('web.soon.noSave')} />
    </Block>
  )
}

/** Whether the server sends WhatsApp messages itself; asked only when the user may know it. */
export function WhatsAppState({ admin, me }: { admin: AdminApi; me: Me }) {
  const allowed = can(me, ...Permissions.useMarketing)
  const status = useLoad(useCallback(async () => (allowed ? admin.marketingStatus() : null), [admin, allowed]))
  if (!allowed) return <Badge>{t('web.soon.noPermission')}</Badge>
  if (status.error) return <span role="alert" className="text-sm text-red-700">{status.error}</span>
  return status.data ? <Badge tone={status.data.whatsAppApi ? 'good' : 'neutral'}>{t(status.data.whatsAppApi ? 'web.soon.waOn' : 'web.soon.waOff')}</Badge> : null
}

// System settings (design guide 4.18), apart from "my account" (owner rule 2026-12-28). Real today: the company, the exchange rate and the financial year (step 5.147), who approves what (step 5.170), the WhatsApp state and the shift alerts.
export function SystemSettingsPage({ admin, me, company, onOpen }: { admin: AdminApi; me: Me; company: string; onOpen?: (id: string) => void }) {
  const [tab, setTab] = useState('company')
  const card = useLoad(useCallback(() => admin.companyCard(company), [admin, company]))
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.systemSettings')} missing={t('web.soon.systemSettings')} />
      <TabbedView name="settings" label={t('web.tab.systemSettings')} value={tab} onChange={setTab} items={tabs.map(([id, label]) => ({ id, label: t(label) }))}>
        {tab === 'company' && (
          <>
            <Block title={t('web.soon.companyNow')} hint={t('web.soon.companyNowHint')}>
              {card.error && <p role="alert" className="text-sm text-red-700">{card.error}</p>}
              <Facts items={[[t('web.soon.companyName'), card.data?.name], [t('web.soon.companyCode'), company]]} />
            </Block>
            <AccountingPart admin={admin} me={me} part="company" />
          </>
        )}
        {tab === 'currency' && (
          <>
            <AccountingPart admin={admin} me={me} part="currency" />
            <DeadSettings title="web.soon.paymentTerms" hint="web.acc.termsHint" fields={[{ label: 'web.soon.paymentTerms', kind: 'select' }]} />
          </>
        )}
        {tab === 'approvals' && <WorkRules admin={admin} me={me} />}
        {tab === 'invoice' && (
          <Block title={t('web.soon.setInvoice')} hint={t('web.settings.papersHint')}>
            {onOpen && <div><button className="tool-button" onClick={() => onOpen('documents')}>{t('web.tab.documents')}</button></div>}
          </Block>
        )}
        {tab === 'messages' && (
          <>
            <Block title="WhatsApp" hint={t('web.soon.waHint')}><div><WhatsAppState admin={admin} me={me} /></div></Block>
            <DeadSettings title="web.soon.autoMessages" hint="web.soon.autoMessagesHint" switches={['web.soon.sendInvoice', 'web.soon.sendReminder', 'web.soon.smsFallback']} />
          </>
        )}
        {tab === 'gps' && (
          <>
            {can(me, ...Permissions.alerts) && can(me, ...Permissions.handleAlerts) && <ShiftAlerts admin={admin} />}
            <DeadSettings title="web.soon.setGps" hint="web.soon.setGpsHint" switches={['web.soon.keepPoints', 'web.soon.deliveryPhoto']} />
          </>
        )}
      </TabbedView>
    </section>
  )
}

function ShiftAlerts({ admin }: { admin: AdminApi }) {
  const settings = useLoad(useCallback(() => admin.shiftAlertSettings(), [admin]))
  const [saved, setSaved] = useState(false)
  return (
    <Block title={t('web.alerts.shiftSettings')} hint={t('web.soon.shiftHint')}>
      {settings.error && <p role="alert" className="text-sm text-red-700">{settings.error}</p>}
      {saved && <p role="status" className="text-sm text-green-800">{t('web.c360.saved')}</p>}
      {settings.data && <ShiftSettingsForm key={`${settings.data.shiftWindowHours}-${settings.data.stationaryMinutes}`} admin={admin} current={settings.data} onSaved={() => { setSaved(true); settings.reload() }} />}
    </Block>
  )
}
