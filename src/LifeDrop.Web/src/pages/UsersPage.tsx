import { confirmAction } from '../components/ask.tsx'
import { Download } from 'lucide-react'
import { Badge } from '../components/Badge.tsx'
import { downloadCsv } from '../lib/downloadCsv.ts'
import { EmptyState, LoadState } from '../components/states.tsx'
import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
import { FormModal } from '../components/Modal.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { Field } from '../components/Field.tsx'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AdminApi, can, Permissions, type Me, type Place, type Role, type UserSummary } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { RolesPanel } from '../components/RolesPanel.tsx'
import { SortTh, useSort } from '../components/sort.tsx'
import { WhatsAppButton } from '../components/WhatsAppButton.tsx'

export function UsersPage({ admin, me, startNew = false }: { admin: AdminApi; me: Me; startNew?: boolean }) {
  const [view, setView] = useState<'users' | 'roles'>('users')
  const [showInactive, setShowInactive] = useState(false)
  const users = useLoad(useCallback(() => admin.users(showInactive), [admin, showInactive]))
  const canKill = can(me, ...Permissions.killSessions)
  const canAssign = can(me, ...Permissions.assignRoles)
  const roles = useLoad(useCallback(() => (canAssign ? admin.roles() : Promise.resolve<Role[]>([])), [admin, canAssign]))
  const action = useAction(users.reload)
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const query = text.trim().toLowerCase()
  const found = users.data?.filter((u) => (!role || u.roles.includes(role)) && (!query || [u.email, u.teamName, u.city, u.phone].some((v) => v?.toLowerCase().includes(query)))) ?? null
  const roleNames = [...new Set((users.data ?? []).flatMap((u) => u.roles))].sort()
  const sorted = useSort(found, { email: (u) => u.email ?? u.id, roles: (u) => u.roles.join(', '), team: (u) => u.teamName, city: (u) => u.city, phone: (u) => u.phoneType, sessions: (u) => u.activeSessions, status: (u) => u.isActive })

  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState({ email: '', password: '', roleId: '', phone: '' })
  const [created, setCreated] = useState(false)
  const [creating, setCreating] = useState(startNew)

  async function add(event: FormEvent) {
    event.preventDefault()
    setCreated(false)
    const done = await action.run(async () => (await admin.createUser({ email: form.email.trim(), password: form.password, roleId: form.roleId, phone: form.phone.trim() || undefined }), true))
    if (done) {
      setForm({ email: '', password: '', roleId: '', phone: '' })
      setCreated(true)
      setCreating(false)
    }
  }

  const edited = users.data?.find((u) => u.id === editing)

  async function kill(user: UserSummary) {
    if (!(await confirmAction({ title: t('web.users.endSessions'), text: t('web.users.confirmEnd', { user: user.email ?? user.id }), confirm: t('web.users.endSessions'), danger: true }))) return
    void action.run(() => admin.killSessions(user.id))
  }

  async function deactivate(user: UserSummary) {
    if (!(await confirmAction({ title: t('web.users.deactivate'), text: t('web.users.confirmDeactivate', { user: user.email ?? user.id }), confirm: t('web.users.deactivate'), danger: true }))) return
    void action.run(() => admin.deactivateUser(user.id))
  }

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.users.title')} badge={view === 'users' && found && found.length > 0 && <Badge>{t('web.users.count', { count: found.length })}</Badge>}>
        {view === 'users' && found && found.length > 0 && <button type="button" className="tool-button" onClick={() => downloadCsv('users.csv', [['email', 'roles', 'team', 'city', 'active_sessions', 'active'], ...found.map((u) => [u.email ?? u.id, u.roles.join(' / '), u.teamName, u.city, u.activeSessions, u.isActive ? 'yes' : 'no'])])}><Download className="size-4" aria-hidden="true" />CSV</button>}
        {view === 'users' && canAssign && roles.data && roles.data.length > 0 && <AddButton label={t('web.users.new')} onClick={() => { setCreated(false); setCreating(true) }} />}
      </PageHead>
      {canAssign && <Tabs name="users" label={t('web.users.title')} value={view} onChange={(id) => { setView(id as 'users' | 'roles'); roles.reload() }} items={[{ id: 'users', label: t('web.users.title') }, { id: 'roles', label: t('web.roles.title') }]} />}
      {view === 'users' ? (
      <TabPanel name="users" id="users" active className="space-y-5">
      {created && <p role="status" className="tile text-sm text-green-800">{t('web.users.created')}</p>}
      {!creating && action.error && <p role="alert" className="mb-3 text-sm text-red-700">{action.error}</p>}
      {creating && roles.data && (
        <FormModal title={t('web.users.new')} wide onClose={() => setCreating(false)}>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void add(e)}>
          {action.error && <p role="alert" className="text-sm text-red-700 sm:col-span-2">{action.error}</p>}
          <label className="text-sm">
            {t('web.users.email')}
            <input type="email" autoComplete="off" className="mt-1 block w-full rounded border px-2 py-1" value={form.email} required maxLength={200} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label className="text-sm">
            {t('web.users.newPassword')}
            <input type="password" autoComplete="new-password" className="mt-1 block w-full rounded border px-2 py-1" value={form.password} required minLength={12} maxLength={200} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
          <label className="text-sm">
            {t('web.users.newRole')}
            <select className="mt-1 block w-full rounded border px-2 py-1" value={form.roleId} required onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
              <option value="">{t('web.users.chooseRole')}</option>
              {roles.data.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {t('web.users.mobile')}
            <input type="tel" dir="ltr" autoComplete="off" className="mt-1 block w-full rounded border px-2 py-1" value={form.phone} maxLength={40} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </label>
          <div className="text-end sm:col-span-2">
            <button className="rounded bg-brand-700 px-3 py-1 text-white disabled:opacity-50" disabled={action.busy}>
              {t('web.users.create')}
            </button>
          </div>
        </form>
        </FormModal>
      )}
      <div className="toolbar">
        <Field wide><input type="search" aria-label={t('web.users.search')} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Field><select aria-label={t('web.users.findRole')} value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="">{t('web.export.any')}</option>
          {roleNames.map((x) => <option key={x}>{x}</option>)}
        </select></Field>
        {canAssign && (
          <label className="flex min-h-[2.6rem] items-center gap-2 text-sm">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
            {t('web.users.showInactive')}
          </label>
        )}
      </div>
      <LoadState load={users} empty={t('web.users.none')} />
      {/* A supervisor sees the customers, visits and live map of the teams of his region; without a team he has no region and sees only himself. */}
      {users.data?.filter((u) => u.isActive && u.roles.includes('Supervisor') && !u.teamId).map((u) => (
        <p key={u.id} role="status" className="text-sm text-amber-700">{t('web.users.supervisorNoTeam', { name: u.email ?? u.id })}</p>
      ))}
      {users.data && users.data.length > 0 && found?.length === 0 && <EmptyState text={t('web.users.none')} action={{ label: t('web.state.clearFilters'), onClick: () => { setText(''); setRole('') } }} />}
      {found && found.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <SortTh id="email" className="py-2" sort={sorted.sort} onSort={sorted.toggle}>{t('web.users.email')}</SortTh>
              <SortTh id="roles" sort={sorted.sort} onSort={sorted.toggle}>{t('web.users.roles')}</SortTh>
              <SortTh id="team" sort={sorted.sort} onSort={sorted.toggle}>{t('web.users.team')}</SortTh>
              <SortTh id="city" sort={sorted.sort} onSort={sorted.toggle}>{t('web.users.city')}</SortTh>
              <SortTh id="phone" sort={sorted.sort} onSort={sorted.toggle}>{t('web.users.phone')}</SortTh>
              <SortTh id="sessions" sort={sorted.sort} onSort={sorted.toggle}>{t('web.users.sessions')}</SortTh>
              <SortTh id="status" sort={sorted.sort} onSort={sorted.toggle}>{t('web.users.status')}</SortTh>
              <th />
            </tr>
          </thead>
          <tbody>
            {(sorted.rows ?? found).map((user) => (
              <tr key={user.id} className="border-b align-top">
                <td className="py-2">
                  {user.email ?? user.id}
                  <WhatsAppButton phone={user.phone} who={user.email ?? user.id} />
                </td>
                <td>{user.roles.join(', ') || '—'}</td>
                <td>{user.teamName ?? '—'}</td>
                <td>{user.city ?? '—'}</td>
                <td>{user.phoneType ? (user.phoneType === 'ios' ? 'iPhone' : user.phoneType === 'android' ? 'Android' : user.phoneType) : '—'}</td>
                <td>{user.activeSessions}</td>
                <td><Status value={user.isActive ? 'active' : 'inactive'}>{user.isActive ? t('web.users.active') : t('web.users.inactive')}</Status></td>
                <td className="space-x-2 py-2 text-end">
                  {canAssign && (
                    <button className="tool-button" aria-label={t('web.users.edit', { user: user.email ?? user.id })} onClick={() => setEditing(user.id)}>
                      {t('web.places.edit')}
                    </button>
                  )}
                  {canAssign && user.id !== me.id && (
                    <button className="tool-button" disabled={action.busy} onClick={() => (user.isActive ? deactivate(user) : void action.run(() => admin.activateUser(user.id)))}>
                      {user.isActive ? t('web.users.deactivate') : t('web.users.activate')}
                    </button>
                  )}
                  {canKill && user.activeSessions > 0 && user.id !== me.id && (
                    <button className="tool-button" disabled={action.busy} onClick={() => kill(user)}>
                      {t('web.users.endSessions')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {canAssign && edited && roles.data && (
        <FormModal title={edited.email ?? edited.id} wide onClose={() => setEditing(null)}>
          <UserEditor user={edited} roles={roles.data} self={edited.id === me.id} admin={admin} onClose={() => setEditing(null)} onChanged={users.reload} />
        </FormModal>
      )}
      </TabPanel>
      ) : <TabPanel name="users" id="roles" active><RolesPanel admin={admin} /></TabPanel>}
    </section>
  )
}

// One user in detail (plan step 4.37): city, and the roles with a button to take each away.
export function UserEditor({ user, roles, self, admin, onClose, onChanged }: { user: UserSummary; roles: Role[]; self: boolean; admin: AdminApi; onClose: () => void; onChanged: () => void }) {
  const [city, setCity] = useState(user.city ?? '')
  const [mobile, setMobile] = useState(user.phone ?? '')
  const [email, setEmail] = useState(user.email ?? '')
  const [password, setPassword] = useState('')
  const action = useAction(onChanged)
  const own = roles.filter((role) => user.roles.includes(role.name))
  return (
    <div className="space-y-4 rounded border p-4 text-sm">
      <h3 className="font-semibold">{user.email ?? user.id}</h3>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      {user.isActive && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Field><input type="email" aria-label={t('web.users.email')} className="rounded border px-2 py-1" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <button className="tool-button" disabled={action.busy || !email.trim() || email.trim() === user.email} onClick={() => void action.run(() => admin.changeUserEmail(user.id, email.trim()))}>
              {t('web.users.changeEmail')}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Field><input type="password" autoComplete="new-password" aria-label={t('web.users.newPassword')} className="rounded border px-2 py-1" minLength={12} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <button
              className="rounded border px-2 py-1"
              disabled={action.busy || password.length < 12}
              onClick={() => void action.run(async () => { await admin.setUserPassword(user.id, password); setPassword('') })}
            >
              {t('web.users.setPassword')}
            </button>
          </div>
        </>
      )}
      <UserCities admin={admin} userId={user.id} />
      <div className="flex flex-wrap items-center gap-2">
        <Field><input aria-label={t('web.users.city')} className="rounded border px-2 py-1" maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        <button className="tool-button" disabled={action.busy} onClick={() => void action.run(() => admin.setUserCity(user.id, city.trim() || null))}>
          {t('web.places.save')}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Field><input type="tel" dir="ltr" aria-label={t('web.users.mobile')} className="rounded border px-2 py-1" maxLength={40} value={mobile} onChange={(e) => setMobile(e.target.value)} /></Field>
        <button className="tool-button" disabled={action.busy || mobile.trim() === (user.phone ?? '')} onClick={() => void action.run(() => admin.setUserPhone(user.id, mobile.trim() || null))}>
          {t('web.users.saveMobile')}
        </button>
        <WhatsAppButton phone={mobile} who={user.email ?? user.id} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{t('web.users.roles')}:</span>
        {own.length === 0 && <span>—</span>}
        {own.map((role) => (
          <span key={role.id} className="inline-flex items-center gap-1 rounded border px-2 py-0.5">
            {role.name}
            {!self && (
              <button className="text-red-700" aria-label={t('web.users.removeRole', { role: role.name })} disabled={action.busy} onClick={() => void action.run(() => admin.removeUserRole(user.id, role.id))}>
                ✕
              </button>
            )}
          </span>
        ))}
      </div>
      {user.isActive && (
        <div className="flex flex-wrap items-center gap-2">
          <AssignRole user={user} roles={roles} busy={action.busy} onAssign={(roleId) => void action.run(() => admin.assignRole(user.id, roleId))} />
        </div>
      )}
      <button className="tool-button" onClick={onClose}>
        {t('web.customers.closeHours')}
      </button>
    </div>
  )
}

function AssignRole({ user, roles, busy, onAssign }: { user: UserSummary; roles: Role[]; busy: boolean; onAssign: (roleId: string) => void }) {
  const available = roles.filter((role) => !user.roles.includes(role.name))
  const [roleId, setRoleId] = useState('')
  if (available.length === 0) return null
  return (
    <>
      <select aria-label={t('web.users.roleFor', { user: user.email ?? user.id })} className="rounded border px-1 py-1" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
        <option value="">{t('web.users.addRole')}</option>
        {available.map((role) => (
          <option key={role.id} value={role.id}>
            {role.name}
          </option>
        ))}
      </select>
      <button className="tool-button" disabled={busy || !roleId} onClick={() => onAssign(roleId)}>
        {t('web.action.assign')}
      </button>
    </>
  )
}

// Step 5.59: the cities a sales person works in. At an order he is offered the warehouses and wholesalers of these cities (nothing chosen = all of them).
function UserCities({ admin, userId }: { admin: AdminApi; userId: string }) {
  const [cities, setCities] = useState<Place[]>([])
  const [chosen, setChosen] = useState<string[]>([])
  const [saved, setSaved] = useState<string[]>([])
  const action = useAction(async () => {})
  useEffect(() => {
    let live = true
    Promise.resolve()
      .then(() => Promise.all([admin.places(null), admin.userCities(userId)]))
      .then(([all, mine]) => {
        if (!live) return
        setCities(all)
        setChosen(mine)
        setSaved(mine)
      })
      .catch(() => {})   // the user may not read places; the block then stays empty
    return () => { live = false }
  }, [admin, userId])
  if (cities.length === 0) return null
  const same = chosen.length === saved.length && chosen.every((id) => saved.includes(id))
  return (
    <fieldset className="flex flex-wrap items-center gap-2">
      <legend className="font-medium">{t('web.users.orderCities')}</legend>
      {cities.map((c) => (
        <label key={c.id} className="inline-flex items-center gap-1">
          <input type="checkbox" checked={chosen.includes(c.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((id) => id !== c.id))} />
          {c.name}
        </label>
      ))}
      <button className="tool-button" disabled={action.busy || same} aria-label={t('web.users.saveOrderCities')}
        onClick={() => void action.run(async () => { await admin.setUserCities(userId, chosen); setSaved(chosen) })}>
        {t('web.places.save')}
      </button>
      {action.error && <span role="alert" className="text-red-700">{action.error}</span>}
      <span className="text-xs text-slate-500">{t('web.users.orderCitiesHint')}</span>
    </fieldset>
  )
}
