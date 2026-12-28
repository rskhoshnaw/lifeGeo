import { ArrowLeft, Check } from 'lucide-react'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { AddButton } from './PageHead.tsx'
import { useCallback, useState } from 'react'
import { AdminApi, type PermissionInfo, type Role, type RoleInput } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from './useLoad.ts'
import { confirmAction } from './ask.tsx'

const scopes = ['tenant', 'region', 'own'] as const

// Roles (plan step 4.38): the list, and a form to make a role, change its reach and permissions, or delete it. Default roles keep their name and cannot be deleted.
export function RolesPanel({ admin }: { admin: AdminApi }) {
  const roles = useLoad(useCallback(() => admin.roles(), [admin]))
  const permissions = useLoad(useCallback(() => admin.permissions(), [admin]))
  const [matrix, setMatrix] = useState(false)
  const [editing, setEditing] = useState<Role | 'new' | null>(null)
  const action = useAction(() => {
    roles.reload()
    setEditing(null)
  })

  async function remove(role: Role) {
    if (await confirmAction({ title: t('web.roles.confirmDelete', { role: role.name }), confirm: t('web.ask.yes'), danger: true })) void action.run(() => admin.deleteRole(role.id))
  }

  // A role has a long list of permissions, so it opens in place of the list instead of in a pop-up.
  if (editing && permissions.data) return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" className="icon-button" aria-label={t('web.c360.back')} title={t('web.c360.back')} onClick={() => setEditing(null)}><ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" /></button>
        <h3 className="text-lg font-semibold">{editing === 'new' ? t('web.roles.new') : t('web.roles.edit', { role: editing.name })}</h3>
      </div>
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      <RoleForm
        key={editing === 'new' ? 'new' : editing.id}
        role={editing === 'new' ? null : editing}
        permissions={permissions.data}
        busy={action.busy}
        onSave={(input) => void action.run(() => (editing === 'new' ? admin.createRole(input) : admin.updateRole(editing.id, input)))}
        onClose={() => setEditing(null)}
      />
    </section>
  )

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <div className="segments" role="group" aria-label={t('web.roles.view')}>
          <button type="button" aria-pressed={!matrix} onClick={() => setMatrix(false)}>{t('web.roles.list')}</button>
          <button type="button" aria-pressed={matrix} onClick={() => setMatrix(true)}>{t('web.roles.matrix')}</button>
        </div>
        <AddButton label={t('web.roles.new')} onClick={() => setEditing('new')} />
      </div>
      {(action.error ?? roles.error ?? permissions.error) && <p role="alert" className="text-sm text-red-700">{action.error ?? roles.error ?? permissions.error}</p>}
      {matrix && roles.data && permissions.data && <RoleMatrix roles={roles.data} permissions={permissions.data} />}
      {!matrix && roles.data && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.roles.name')}</th>
              <th>{t('web.roles.scope')}</th>
              <th>{t('web.roles.users')}</th>
              <th>{t('web.roles.permissions')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {roles.data.map((role) => (
              <tr key={role.id} className="border-b">
                <td className="py-2">
                  <span className="me-2">{role.name}</span>
                  {role.isDefault && <Badge>{t('web.roles.default')}</Badge>}
                </td>
                <td>{t(`web.roles.scope.${role.dataScope}` as never)}</td>
                <td>{role.userCount ?? 0}</td>
                <td>{role.permissions?.length ?? 0}</td>
                <td className="space-x-2 text-end">
                  <button className="rounded border px-2 py-1" aria-label={t('web.roles.edit', { role: role.name })} onClick={() => setEditing(role)}>
                    {t('web.places.edit')}
                  </button>
                  {!role.isDefault && (
                    <button className="rounded border px-2 py-1" aria-label={t('web.roles.delete', { role: role.name })} disabled={action.busy || (role.userCount ?? 0) > 0} onClick={() => remove(role)}>
                      {t('web.roles.deleteAction')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
    </section>
  )
}

// Every permission against every role, to compare them; only to read, a role is changed in its own form.
function RoleMatrix({ roles, permissions }: { roles: Role[]; permissions: PermissionInfo[] }) {
  const groups = [...new Set(permissions.map((p) => p.group))]
  return (
    <div className="table-scroll max-h-[70vh]"><table className="w-full text-start text-sm">
      <thead className="sticky top-0 z-10 bg-white">
        <tr><th>{t('web.roles.permissions')}</th>{roles.map((r) => <th key={r.id} className="text-center">{r.name}</th>)}</tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group}>
          <tr><th scope="rowgroup" colSpan={roles.length + 1} className="bg-slate-50">{group}</th></tr>
          {permissions.filter((p) => p.group === group).map((p) => (
            <tr key={p.key}>
              <th scope="row" className="font-normal"><bdi dir="ltr">{p.key}</bdi></th>
              {roles.map((r) => (
                <td key={r.id} className="text-center">
                  {r.permissions?.includes(p.key) ? <Check className="mx-auto size-4 text-green-700" role="img" aria-label={t('web.roles.has')} /> : <span className="text-slate-500" role="img" aria-label={t('web.roles.hasNot')}>—</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      ))}
    </table></div>
  )
}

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

  return (
    <form
      className="space-y-5 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        onSave({ name: name.trim(), dataScope: scope, requiresDeviceBinding: binding, permissions: [...chosen] })
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Field><input aria-label={t('web.roles.name')} required className="rounded border px-2 py-1" maxLength={60} disabled={!!role?.isDefault} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field><select aria-label={t('web.roles.scope')} className="rounded border px-2 py-1" value={scope} onChange={(e) => setScope(e.target.value as RoleInput['dataScope'])}>
          {scopes.map((s) => (
            <option key={s} value={s}>
              {t(`web.roles.scope.${s}` as never)}
            </option>
          ))}
        </select></Field>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={binding} onChange={(e) => setBinding(e.target.checked)} />
          {t('web.roles.binding')}
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((group) => (
          <fieldset key={group} className="tile space-y-1">
            <legend className="px-1 font-medium">{group} <span className="font-normal text-slate-600">({permissions.filter((p) => p.group === group && chosen.has(p.key)).length}/{permissions.filter((p) => p.group === group).length})</span></legend>
            {permissions.filter((p) => p.group === group).map((p) => (
              <label key={p.key} dir="ltr" className="flex items-center gap-2">
                <input type="checkbox" checked={chosen.has(p.key)} onChange={() => toggle(p.key)} />
                {p.key}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
      <div className="flex gap-2">
        <button type="submit" className="rounded border px-3 py-1" disabled={busy || !name.trim()}>
          {t('web.places.save')}
        </button>
        <button type="button" className="rounded border px-3 py-1" onClick={onClose}>
          {t('web.customers.closeHours')}
        </button>
      </div>
    </form>
  )
}
