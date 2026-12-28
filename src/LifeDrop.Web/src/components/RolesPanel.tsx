import { ArrowRight } from 'lucide-react'
import { askSure } from './ask.tsx'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { AddButton } from './PageHead.tsx'
import { Loaded } from './States.tsx'
import { TabPanel, Tabs } from './Tabs.tsx'
import { useCallback, useState } from 'react'
import { AdminApi, type PermissionInfo, type Role, type RoleInput } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from './useLoad.ts'

const scopes = ['tenant', 'region', 'own'] as const

// Roles (plan step 4.38): the list, and a form to make a role, change its reach and permissions, or delete it. Default roles keep their name and cannot be deleted.
export function RolesPanel({ admin }: { admin: AdminApi }) {
  const roles = useLoad(useCallback(() => admin.roles(), [admin]))
  const permissions = useLoad(useCallback(() => admin.permissions(), [admin]))
  const [editing, setEditing] = useState<Role | 'new' | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const action = useAction(() => {
    roles.reload()
    setEditing(null)
  })
  const save = async (input: RoleInput) => {
    const done = await action.run(async () => (await (editing === 'new' || !editing ? admin.createRole(input) : admin.updateRole(editing.id, input)), true))
    if (done) setSaved(input.name)
  }
  const edit = (role: Role | 'new') => {
    setSaved(null)
    setEditing(role)
  }

  async function remove(role: Role) {
    if (await askSure(t('web.roles.confirmDelete', { role: role.name }))) void action.run(() => admin.deleteRole(role.id))
  }

  if (editing && permissions.data) {
    return (
      <>
        {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
        <RoleForm key={editing === 'new' ? 'new' : editing.id} role={editing === 'new' ? null : editing} permissions={permissions.data} busy={action.busy} onSave={(input) => void save(input)} onClose={() => setEditing(null)} />
      </>
    )
  }
  return (
    <section className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{t('web.roles.title')}</h3>
        <AddButton label={t('web.roles.new')} onClick={() => edit('new')} />
      </div>
      {saved && <p role="status" className="tile text-green-800">{t('web.roles.saved', { role: saved })}</p>}
      {(action.error ?? permissions.error) && <p role="alert" className="text-red-700">{action.error ?? permissions.error}</p>}
      <Loaded load={roles}>{(all) => (
        <div className="table-scroll"><table className="w-full">
          <thead>
            <tr>
              <th>{t('web.roles.name')}</th>
              <th>{t('web.roles.scope')}</th>
              <th>{t('web.roles.users')}</th>
              <th>{t('web.roles.permissions')}</th>
              <th>{t('web.roles.binding')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {all.map((role) => (
              <tr key={role.id}>
                <td>{role.name} {role.isDefault && <Badge>{t('web.roles.default')}</Badge>}</td>
                <td>{t(`web.roles.scope.${role.dataScope}` as never)}</td>
                <td>{role.userCount ?? 0}</td>
                <td>{role.permissions?.length ?? 0}</td>
                <td>{role.requiresDeviceBinding ? '✓' : '—'}</td>
                <td>
                  <div className="flex justify-end gap-2">
                    <button className="border px-2 py-1" aria-label={t('web.roles.edit', { role: role.name })} onClick={() => edit(role)}>{t('web.places.edit')}</button>
                    {!role.isDefault && <button className="border px-2 py-1 text-red-700" aria-label={t('web.roles.delete', { role: role.name })} disabled={action.busy || (role.userCount ?? 0) > 0} onClick={() => void remove(role)}>{t('web.roles.deleteAction')}</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}</Loaded>
    </section>
  )
}

// The form is long, so it takes the place of the list and has two tabs (owner rule: a long form is a page of its own).
export function RoleForm({ role, permissions, busy, onSave, onClose }: { role: Role | null; permissions: PermissionInfo[]; busy: boolean; onSave: (input: RoleInput) => void; onClose: () => void }) {
  const [name, setName] = useState(role?.name ?? '')
  const [scope, setScope] = useState<RoleInput['dataScope']>((role?.dataScope as RoleInput['dataScope']) ?? 'own')
  const [binding, setBinding] = useState(role?.requiresDeviceBinding ?? false)
  const [chosen, setChosen] = useState<Set<string>>(new Set(role?.permissions ?? []))
  const groups = [...new Set(permissions.map((p) => p.group))]

  function toggle(key: string) {
    const next = new Set(chosen)
    if (!next.delete(key)) next.add(key)
    setChosen(next)
  }

  function toggleGroup(keys: string[], on: boolean) {
    const next = new Set(chosen)
    for (const key of keys) if (on) next.add(key); else next.delete(key)
    setChosen(next)
  }
  const [tab, setTab] = useState('basics')

  return (
    <form
      className="panel space-y-5 p-5 text-sm lg:p-6"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ name: name.trim(), dataScope: scope, requiresDeviceBinding: binding, permissions: [...chosen] })
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="icon-button" aria-label={t('web.roles.back')} title={t('web.roles.back')} onClick={onClose}><ArrowRight className="size-5 ltr:rotate-180" aria-hidden="true" /></button>
        <h3 className="flex-1 text-lg font-semibold">{role ? t('web.roles.edit', { role: role.name }) : t('web.roles.new')}</h3>
        <button type="button" className="border px-4 py-2" onClick={onClose}>{t('web.dash.cancel')}</button>
        <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={busy || !name.trim()}>{t('web.places.save')}</button>
      </div>
      <Tabs name="role" label={t('web.roles.title')} value={tab} onChange={setTab} items={[{ id: 'basics', label: t('web.roles.basics') }, { id: 'permissions', label: t('web.roles.permissions'), count: chosen.size }]} />
      <TabPanel name="role" id="basics" active={tab === 'basics'} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field><input aria-label={t('web.roles.name')} maxLength={60} disabled={!!role?.isDefault} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field><select aria-label={t('web.roles.scope')} value={scope} onChange={(e) => setScope(e.target.value as RoleInput['dataScope'])}>
          {scopes.map((s) => <option key={s} value={s}>{t(`web.roles.scope.${s}` as never)}</option>)}
        </select></Field>
        <label className="flex items-center gap-2 self-end pb-2">
          <input type="checkbox" checked={binding} onChange={(e) => setBinding(e.target.checked)} />
          {t('web.roles.binding')}
        </label>
      </TabPanel>
      <TabPanel name="role" id="permissions" active={tab === 'permissions'} className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((group) => {
          const keys = permissions.filter((p) => p.group === group).map((p) => p.key)
          const on = keys.filter((key) => chosen.has(key)).length
          return (
            <fieldset key={group} className="tile min-w-0">
              <legend className="sr-only">{group}</legend>
              <label className="mb-2 flex items-center gap-2 border-b pb-2 font-semibold">
                <input type="checkbox" aria-label={t('web.roles.group', { group })} checked={on === keys.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < keys.length }} onChange={(e) => toggleGroup(keys, e.target.checked)} />
                <span className="flex-1">{group}</span>
                <span className="text-xs font-normal text-slate-600">{on} / {keys.length}</span>
              </label>
              {keys.map((key) => (
                <label key={key} className="flex items-center gap-2 py-1">
                  <input type="checkbox" checked={chosen.has(key)} onChange={() => toggle(key)} />
                  <span dir="ltr">{key}</span>
                </label>
              ))}
            </fieldset>
          )
        })}
      </TabPanel>
    </form>
  )
}
