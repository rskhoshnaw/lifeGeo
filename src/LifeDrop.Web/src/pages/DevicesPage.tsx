import { Field } from '../components/Field.tsx'
import { useCallback, useState } from 'react'
import { AdminApi, type Device, type DeviceStatus } from '../api/admin.ts'
import { Badge } from '../components/Badge.tsx'
import { t, type TextKey } from '../i18n.ts'
import { askSure, askValue } from '../components/ask.tsx'
import { PageHead } from '../components/PageHead.tsx'
import { Loaded } from '../components/States.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { SortTh, useSort } from '../components/sort.tsx'

const filters: { value: DeviceStatus | 'all'; label: TextKey }[] = [
  { value: 'pending', label: 'web.devices.pending' },
  { value: 'approved', label: 'web.devices.approved' },
  { value: 'blocked', label: 'web.devices.blocked' },
  { value: 'all', label: 'web.devices.all' },
]
const statusText: Record<DeviceStatus, TextKey> = { pending: 'web.devices.pending', approved: 'web.devices.approved', blocked: 'web.devices.blocked' }

// Only shown to users with a device permission; the server checks approve/block again.
export function DevicesPage({ admin }: { admin: AdminApi }) {
  const [filter, setFilter] = useState<DeviceStatus | 'all'>('pending')
  const [platform, setPlatform] = useState('')
  const [search, setSearch] = useState('')
  const devices = useLoad(useCallback(() => admin.devices(filter === 'all' ? undefined : filter, platform || undefined, search), [admin, filter, platform, search]))
  const action = useAction(devices.reload)
  const sorted = useSort(devices.data, { user: (d) => d.userEmail ?? d.userId, device: (d) => d.adminLabel || d.label, app: (d) => d.appVersion, registered: (d) => d.registeredAt, status: (d) => d.status })

  async function block(device: Device) {
    if (!(await askSure(t('web.devices.confirmBlock', { device: device.label, user: device.userEmail ?? device.userId })))) return
    void action.run(() => admin.blockDevice(device.id))
  }

  async function rename(device: Device) {
    const label = await askValue(t('web.devices.labelPrompt', { device: device.label }), device.adminLabel ?? '', { optional: true })
    if (label !== null) void action.run(() => admin.setDeviceLabel(device.id, label || null))
  }

  async function remove(device: Device) {
    if (await askSure(t('web.devices.confirmDelete', { device: device.adminLabel ?? device.label, user: device.userEmail ?? device.userId }))) void action.run(() => admin.deleteDevice(device.id))
  }

  return (
    <section className="space-y-6 p-6 text-sm">
      <PageHead title={t('web.devices.title')} />
      <Tabs name="devices" label={t('web.devices.show')} value={filter} onChange={(id) => setFilter(id as DeviceStatus | 'all')} items={filters.map((f) => ({ id: f.value, label: t(f.label) }))} />
      <TabPanel name="devices" id={filter} active className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Field><select aria-label={t('web.devices.platform')} className="rounded border px-1 py-1" value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="">{t('web.devices.allPlatforms')}</option>
          <option value="android">Android</option>
          <option value="ios">iPhone</option>
        </select></Field>
        <Field><input aria-label={t('web.devices.search')} className="rounded border px-2 py-1" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
      </div>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <Loaded load={devices} none={t('web.devices.none')}>{(all) => (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <SortTh id="user" className="py-2" sort={sorted.sort} onSort={sorted.toggle}>{t('web.devices.user')}</SortTh>
              <SortTh id="device" sort={sorted.sort} onSort={sorted.toggle}>{t('web.devices.device')}</SortTh>
              <SortTh id="app" sort={sorted.sort} onSort={sorted.toggle}>{t('web.devices.app')}</SortTh>
              <SortTh id="registered" sort={sorted.sort} onSort={sorted.toggle}>{t('web.devices.registered')}</SortTh>
              <SortTh id="status" sort={sorted.sort} onSort={sorted.toggle}>{t('web.devices.status')}</SortTh>
              <th />
            </tr>
          </thead>
          <tbody>
            {(sorted.rows ?? all).map((device) => (
              <tr key={device.id} className="border-b">
                <td className="py-2">{device.userEmail ?? device.userId}</td>
                <td>
                  {device.adminLabel ? <strong>{device.adminLabel}</strong> : null} {device.label} ({device.platform === 'ios' ? 'iPhone' : 'Android'})
                  {device.model ? ` · ${device.model}` : ''}
                </td>
                <td>
                  {device.appVersion}
                  {device.osVersion ? ` · ${device.osVersion}` : ''}
                </td>
                <td>{new Date(device.registeredAt).toLocaleString('en-GB', { timeZone: 'Asia/Baghdad' })}</td>
                <td><Badge tone={({ approved: 'good', pending: 'warn', blocked: 'bad' } as const)[device.status]}>{t(statusText[device.status])}</Badge></td>
                <td className="whitespace-nowrap py-2 text-end [&>button]:ms-2">
                  <button className="rounded border px-2 py-1" disabled={action.busy} onClick={() => rename(device)}>
                    {t('web.devices.rename')}
                  </button>
                  <button className="rounded border px-2 py-1 text-red-700" disabled={action.busy} onClick={() => remove(device)}>
                    {t('web.devices.delete')}
                  </button>
                  {device.status === 'pending' && (
                    <button className="rounded border px-2 py-1" disabled={action.busy} onClick={() => void action.run(() => admin.approveDevice(device.id))}>
                      {t('web.action.approve')}
                    </button>
                  )}
                  {device.status !== 'blocked' && (
                    <button className="rounded border px-2 py-1 text-red-700" disabled={action.busy} onClick={() => block(device)}>
                      {t('web.action.block')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}</Loaded>
      </TabPanel>
    </section>
  )
}
