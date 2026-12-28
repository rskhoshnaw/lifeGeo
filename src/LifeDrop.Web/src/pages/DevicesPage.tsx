import { Field } from '../components/Field.tsx'
import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, type Device, type DeviceStatus } from '../api/admin.ts'
import { FormModal } from '../components/Modal.tsx'
import { PageHead } from '../components/PageHead.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { Badge } from '../components/Badge.tsx'
import { t, type TextKey } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { SortTh, useSort } from '../components/sort.tsx'
import { confirmAction } from '../components/ask.tsx'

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
  const [renaming, setRenaming] = useState<Device | null>(null)
  const [label, setLabel] = useState('')
  const sorted = useSort(devices.data, { user: (d) => d.userEmail ?? d.userId, device: (d) => d.adminLabel || d.label, app: (d) => d.appVersion, registered: (d) => d.registeredAt, status: (d) => d.status })

  async function block(device: Device) {
    if (!(await confirmAction({ title: t('web.action.block'), text: t('web.devices.confirmBlock', { device: device.label, user: device.userEmail ?? device.userId }), confirm: t('web.action.block'), danger: true }))) return
    void action.run(() => admin.blockDevice(device.id))
  }

  async function rename(e: FormEvent) {
    e.preventDefault()
    if (renaming && await action.run(async () => (await admin.setDeviceLabel(renaming.id, label.trim() || null), true))) setRenaming(null)
  }

  async function remove(device: Device) {
    if (await confirmAction({ title: t('web.devices.confirmDelete', { device: device.adminLabel ?? device.label, user: device.userEmail ?? device.userId }), confirm: t('web.ask.yes'), danger: true })) void action.run(() => admin.deleteDevice(device.id))
  }

  return (
    <section className="space-y-5 p-6">
      <PageHead title={t('web.devices.title')} />
      <Tabs name="devices" label={t('web.devices.show')} value={filter} onChange={(id) => setFilter(id as DeviceStatus | 'all')} items={filters.map((f) => ({ id: f.value, label: t(f.label) }))} />
      <TabPanel name="devices" id={filter} active className="space-y-5">
      <div className="toolbar">
        <Field wide><input type="search" aria-label={t('web.devices.search')} className="rounded border px-2 py-1" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <Field><select aria-label={t('web.devices.platform')} className="rounded border px-1 py-1" value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="">{t('web.devices.allPlatforms')}</option>
          <option value="android">Android</option>
          <option value="ios">iPhone</option>
        </select></Field>
      </div>
      {!renaming && (devices.error ?? action.error) && <p role="alert" className="text-sm text-red-700">{action.error ?? devices.error}</p>}
      {devices.data?.length === 0 && <p className="text-slate-600">{t('web.devices.none')}</p>}
      {devices.data && devices.data.length > 0 && (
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
            {(sorted.rows ?? devices.data).map((device) => (
              <tr key={device.id} className="border-b">
                <td className="py-2">{device.userEmail ?? device.userId}</td>
                <td>
                  {device.adminLabel && <strong className="block">{device.adminLabel}</strong>}
                  <span className={device.adminLabel ? 'text-xs text-slate-600' : ''}>{device.label} ({device.platform === 'ios' ? 'iPhone' : 'Android'}){device.model ? ` · ${device.model}` : ''}</span>
                </td>
                <td>
                  {device.appVersion}
                  {device.osVersion ? ` · ${device.osVersion}` : ''}
                </td>
                <td>{new Date(device.registeredAt).toLocaleString('en-GB', { timeZone: 'Asia/Baghdad' })}</td>
                <td><Badge tone={({ approved: 'good', pending: 'warn', blocked: 'bad' } as const)[device.status]}>{t(statusText[device.status])}</Badge></td>
                <td className="space-x-2 py-2 text-end">
                  <button className="rounded border px-2 py-1" disabled={action.busy} onClick={() => { setLabel(device.adminLabel ?? ''); setRenaming(device) }}>
                    {t('web.devices.rename')}
                  </button>
                  <button className="rounded border px-2 py-1 text-red-700" disabled={action.busy} onClick={() => remove(device)}>
                    {t('web.devices.delete')}
                  </button>
                  {device.status === 'pending' && (
                    <button className="rounded bg-brand-700 px-3 py-1 text-white" disabled={action.busy} onClick={() => void action.run(() => admin.approveDevice(device.id))}>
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
      )}
      </TabPanel>
      {renaming && (
        <FormModal title={`${t('web.devices.rename')}: ${renaming.label}`} onClose={() => setRenaming(null)}>
          <form className="grid gap-4 text-sm" onSubmit={(e) => void rename(e)}>
            {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
            <Field><input aria-label={t('web.devices.labelPrompt', { device: renaming.label })} className="rounded border px-2 py-1" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
            <button type="submit" className="rounded border px-4 py-2" disabled={action.busy}>{t('web.places.save')}</button>
          </form>
        </FormModal>
      )}
    </section>
  )
}
