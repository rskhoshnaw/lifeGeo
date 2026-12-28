import { useCallback, useState } from 'react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import type { CompanyProfile } from '../api/client.ts'
import { Facts } from '../components/PageHead.tsx'
import { Block, SoonBadge, SoonButton, SoonFields, SoonHead, SoonTable } from '../components/Planned.tsx'
import { word } from '../components/figures.ts'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'
import { ShiftSettingsForm } from './AlertsPage.tsx'

const tabs = ['company', 'money', 'invoice', 'messages', 'gps']
const text = (id: string) => t(`web.system.${id}` as TextKey)

// The settings of the company (design guide 4.18), apart from "My account". Real: the company's name and phone (read only: the platform changes them), whether the
// WhatsApp API is connected, and the shift rules of the alerts. Everything else has no place on the server yet, so its fields are off.
export function SystemSettingsPage({ admin, me, pages, company, onOpen }: { admin: AdminApi; me: Me; pages: string[]; company: CompanyProfile & { code: string }; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState('company')
  const [saved, setSaved] = useState(false)
  const alerts = pages.includes('alerts')
  const marketing = can(me, ...Permissions.useMarketing)
  const shifts = useLoad(useCallback(async () => (alerts ? admin.shiftAlertSettings() : null), [admin, alerts]))
  const whatsApp = useLoad(useCallback(async () => (marketing ? admin.marketingStatus() : null), [admin, marketing]))
  return (
    <section className="space-y-6 p-4 lg:p-6">
      <SoonHead title={t('web.tab.systemSettings')} hint={text('hint')} missing={text('missing')}><SoonButton label={text('save')} /></SoonHead>
      <Tabs name="system" label={t('web.tab.systemSettings')} value={tab} onChange={setTab} items={tabs.map((id) => ({ id, label: text(id) }))} />
      <TabPanel name="system" id="company" active={tab === 'company'} className="grid items-start gap-6 lg:grid-cols-2">
        <Block title={text('company')} hint={text('companyHint')}>
          <Facts items={[[text('code'), company.code], [word('name'), company.name ?? t('web.reports.noValue')], [text('supportPhone'), company.supportPhone ? <bdi key="p" dir="ltr">{company.supportPhone}</bdi> : t('web.reports.noValue')], [text('industry'), text(company.industry === 'food' ? 'industryFood' : 'industryPharma')]]} />
          {pages.includes('wording') && <button className="tool-button mt-5" onClick={() => onOpen('wording')}>{t('web.tab.wording')}</button>}
        </Block>
        <Block title={text('legal')} hint={text('legalHint')} end={<SoonBadge />}><SoonFields fields={[{ name: 'legalName' }, { name: 'taxNumber' }, { name: 'licenseNumber' }, { name: 'email' }, { name: 'address', type: 'area' }]} /></Block>
      </TabPanel>
      <TabPanel name="system" id="money" active={tab === 'money'} className="grid items-start gap-6 lg:grid-cols-2">
        <Block title={text('rate')} hint={text('rateHint')} end={<SoonBadge />}><SoonFields fields={[{ name: 'baseCurrency', type: 'select' }, { name: 'rate', type: 'number' }, { name: 'rateDate', type: 'date' }, { name: 'rounding', type: 'select' }]} /></Block>
        <Block title={text('fiscal')} hint={text('fiscalHint')} end={<SoonBadge />}><SoonFields fields={[{ name: 'fiscalStart', type: 'date' }, { name: 'lockUntil', type: 'date' }, { name: 'paymentTerms', type: 'number' }, { name: 'creditLimit', type: 'number' }]} /></Block>
        <div className="lg:col-span-2"><Block title={text('rateHistory')} end={<SoonBadge />}><SoonTable label={text('rateHistory')} heads={['date', 'currency', 'rate', 'by'].map(word)} /></Block></div>
      </TabPanel>
      <TabPanel name="system" id="invoice" active={tab === 'invoice'} className="grid items-start gap-6 lg:grid-cols-2">
        <Block title={text('numbering')} hint={text('numberingHint')}>
          <Facts items={[[text('start'), '\u206610000\u2069'], [text('series'), text('seriesValue')], [text('given'), text('givenValue')]]} />
        </Block>
        <Block title={text('design')} hint={text('designHint')} end={<SoonBadge />}><SoonFields fields={[{ name: 'prefix' }, { name: 'paper', type: 'select' }, { name: 'barcodeType', type: 'select' }, { name: 'labelSize', type: 'select' }, { name: 'footer', type: 'area' }]} /></Block>
      </TabPanel>
      <TabPanel name="system" id="messages" active={tab === 'messages'} className="grid items-start gap-6 lg:grid-cols-2">
        <Block title={text('whatsapp')} hint={text('whatsappHint')}>
          {whatsApp.error && <p role="alert" className="text-sm text-red-700">{whatsApp.error}</p>}
          <Facts items={[[word('status'), !marketing ? t('web.c360.noAccess') : whatsApp.data ? t(whatsApp.data.whatsAppApi ? 'web.integrations.on' : 'web.integrations.off') : '…']]} />
          {pages.includes('marketing') && <button className="tool-button mt-5" onClick={() => onOpen('marketing')}>{t('web.tab.marketing')}</button>}
        </Block>
        <Block title={text('sms')} hint={text('smsHint')} end={<SoonBadge />}><SoonFields fields={[{ name: 'provider', type: 'select' }, { name: 'sender' }, { name: 'quietFrom' }, { name: 'quietTo' }]} /></Block>
      </TabPanel>
      <TabPanel name="system" id="gps" active={tab === 'gps'} className="space-y-6">
        <Block title={text('shift')} hint={text('shiftHint')}>
          {!alerts && <p className="text-sm text-slate-600">{t('web.c360.noAccess')}</p>}
          {shifts.error && <p role="alert" className="text-sm text-red-700">{shifts.error}</p>}
          {shifts.data && can(me, ...Permissions.handleAlerts)
            ? <ShiftSettingsForm key={`${shifts.data.shiftWindowHours}-${shifts.data.stationaryMinutes}`} admin={admin} current={shifts.data} onSaved={() => { setSaved(true); shifts.reload() }} />
            : shifts.data && <Facts items={[[t('web.alerts.shiftHours'), shifts.data.shiftWindowHours], [t('web.alerts.stationaryMinutes'), shifts.data.stationaryMinutes]]} />}
          {saved && <p role="status" className="mt-3 text-sm text-green-800">{text('saved')}</p>}
        </Block>
        <Block title={text('tracking')} hint={text('trackingHint')} end={<SoonBadge />}><SoonFields fields={[{ name: 'interval', type: 'number' }, { name: 'radius', type: 'number' }, { name: 'retention', type: 'number' }, { name: 'mockPolicy', type: 'select' }]} /></Block>
      </TabPanel>
    </section>
  )
}
