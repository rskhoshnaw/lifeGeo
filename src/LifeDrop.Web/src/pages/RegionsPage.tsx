import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, PageHead } from '../components/PageHead.tsx'
import { Plus } from 'lucide-react'
import { useCallback, useState, type FormEvent, type ReactNode } from 'react'
import { AdminApi, can, Permissions, type Me, type Region, type Team, type UserSummary } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'

// Regions and teams (plan step 1.18, decision D11): the sales manager defines regions, teams (one region each)
// and team members. Readers see the lists; changes are shown only with the manage permissions.
export function RegionsPage({ admin, me }: { admin: AdminApi; me: Me }) {
  const regions = useLoad(useCallback(() => admin.regions(), [admin]))
  const canTeams = can(me, ...Permissions.readTeams)
  const teams = useLoad(useCallback(() => (canTeams ? admin.teams() : Promise.resolve<Team[]>([])), [admin, canTeams]))
  const canManageTeams = can(me, ...Permissions.manageTeams)
  // Members come from /users, which needs its own permission; without it the member lists stay hidden.
  const users = useLoad(useCallback(() => (canManageTeams ? admin.users().catch(() => [] as UserSummary[]) : Promise.resolve<UserSummary[]>([])), [admin, canManageTeams]))
  const [reloadRegions, reloadTeams, reloadUsers] = [regions.reload, teams.reload, users.reload]
  const reloadAll = useCallback(() => {
    reloadRegions()
    reloadTeams()
    reloadUsers()
  }, [reloadRegions, reloadTeams, reloadUsers])
  const action = useAction(reloadAll)
  const canManageRegions = can(me, ...Permissions.manageRegions)
  const [dialog, setDialog] = useState<'region' | 'team' | null>(null)
  const [regionName, setRegionName] = useState('')
  const [teamName, setTeamName] = useState('')
  const [teamRegion, setTeamRegion] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const edited = teams.data?.find((team) => team.id === editing)

  function addRegion(e: FormEvent) {
    e.preventDefault()
    const name = regionName.trim()
    if (name) void action.run(async () => (await admin.createRegion(name), setRegionName(''), setDialog(null)))
  }

  function addTeam(e: FormEvent) {
    e.preventDefault()
    const name = teamName.trim()
    if (name && teamRegion) void action.run(async () => (await admin.createTeam(name, teamRegion), setTeamName(''), setDialog(null)))
  }

  const regionLabel = (id: string) => regions.data?.find((r: Region) => r.id === id)?.name ?? id
  const membersOf = (id: string) => (users.data ?? []).filter((u) => u.teamId === id)
  const error = action.error ?? regions.error ?? teams.error
  const alert = error && <p role="alert" className="text-sm text-red-700">{error}</p>
  return (
    <section className="space-y-5 p-6">
      <PageHead title={t('web.tab.regions')}>
        {canManageRegions && <button className="tool-button" onClick={() => setDialog('region')}><Plus className="size-4" aria-hidden="true" />{t('web.regions.add')}</button>}
        {canManageTeams && regions.data && <AddButton label={t('web.teams.add')} onClick={() => setDialog('team')} />}
      </PageHead>
      {!dialog && !edited && alert}
      <div className={canTeams ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : ''}>
        <div className="space-y-3 text-sm">
          <h3 className="text-lg font-semibold">{t('web.regions.title')}</h3>
          {regions.data?.length === 0 && <p className="text-slate-600">{t('web.regions.none')}</p>}
          {regions.data && regions.data.length > 0 && (
            <div className="table-scroll"><table className="w-full text-start">
              <thead>
                <tr>
                  <th>{t('web.regions.namePlaceholder')}</th>
                  {canTeams && <th>{t('web.teams.title')}</th>}
                  {canManageRegions && <th />}
                </tr>
              </thead>
              <tbody>
                {regions.data.map((region) => (
                  <tr key={region.id}>
                    <td>{region.name}</td>
                    {canTeams && <td>{(teams.data ?? []).filter((team) => team.regionId === region.id).length}</td>}
                    {canManageRegions && (
                      <td>
                        <label className="inline-flex items-center gap-2">
                          <input type="checkbox" checked={!!region.hidePrices} disabled={action.busy} onChange={(e) => void action.run(() => admin.setRegionHidePrices(region.id, e.target.checked))} />
                          {t('web.regions.hidePrices')}
                        </label>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
        {canTeams && (
          <div className="space-y-3 text-sm">
            <h3 className="text-lg font-semibold">{t('web.teams.title')}</h3>
            {teams.data?.length === 0 && <p className="text-slate-600">{t('web.teams.none')}</p>}
            <div className="grid gap-4 md:grid-cols-2">
              {teams.data?.map((team) => {
                const members = membersOf(team.id)
                return (
                  <article key={team.id} className="panel space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className="font-semibold">{team.name}</h4>
                        <p className="text-slate-600">{regionLabel(team.regionId)}</p>
                      </div>
                      {canManageTeams && (
                        <button className="shrink-0 rounded border px-3 py-1" aria-label={`${t('web.places.edit')} ${team.name}`} onClick={() => setEditing(team.id)}>{t('web.places.edit')}</button>
                      )}
                    </div>
                    <p className="break-words">{t('web.teams.leader')}: {team.leaderEmail ?? t('web.teams.noLeader')}</p>
                    {canManageTeams && (
                      <div className="space-y-2">
                        <p className="text-xs text-slate-600">{t('web.teams.members')}: {members.length}</p>
                        {members.length > 0 && (
                          <ul className="flex flex-wrap gap-2">
                            {members.map((u) => <li key={u.id} className="max-w-full rounded bg-slate-100 px-2 py-0.5 text-xs break-all">{u.email ?? u.id}</li>)}
                          </ul>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </div>
        )}
      </div>
      {dialog === 'region' && (
        <FormModal title={t('web.regions.add')} onClose={() => setDialog(null)}>
          <form onSubmit={addRegion} className="grid gap-4 text-sm">
            {alert}
            <Field><input aria-label={t('web.regions.newName')} className="rounded border px-2 py-1" value={regionName} onChange={(e) => setRegionName(e.target.value)} /></Field>
            <button type="submit" className="rounded border px-4 py-2" disabled={action.busy || !regionName.trim()}>
              {t('web.regions.add')}
            </button>
          </form>
        </FormModal>
      )}
      {dialog === 'team' && regions.data && (
        <FormModal title={t('web.teams.add')} onClose={() => setDialog(null)}>
          <form onSubmit={addTeam} className="grid gap-4 text-sm">
            {alert}
            <Field><input aria-label={t('web.teams.newName')} className="rounded border px-2 py-1" value={teamName} onChange={(e) => setTeamName(e.target.value)} /></Field>
            <Field><select aria-label={t('web.teams.regionOfNew')} className="rounded border px-1 py-1" value={teamRegion} onChange={(e) => setTeamRegion(e.target.value)}>
              <option value="">{t('web.teams.chooseRegion')}</option>
              {regions.data.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select></Field>
            <button type="submit" className="rounded border px-4 py-2" disabled={action.busy || !teamName.trim() || !teamRegion}>
              {t('web.teams.add')}
            </button>
          </form>
        </FormModal>
      )}
      {canManageTeams && edited && (
        <FormModal title={edited.name} onClose={() => setEditing(null)}>
          <TeamEditor admin={admin} team={edited} regions={regions.data ?? []} users={users.data ?? []} busy={action.busy} run={(change) => void action.run(change)} alert={alert} />
        </FormModal>
      )}
    </section>
  )
}

// One team: its region, its leader and its members. Every change is saved at once, as in the list before.
function TeamEditor({ admin, team, regions, users, busy, run, alert }: { admin: AdminApi; team: Team; regions: Region[]; users: UserSummary[]; busy: boolean; run: (change: () => Promise<unknown>) => void; alert: ReactNode }) {
  const [member, setMember] = useState('')
  const members = users.filter((u) => u.teamId === team.id)
  const others = users.filter((u) => u.teamId !== team.id)
  return (
    <div className="space-y-5 text-sm">
      {alert}
      <div className="grid gap-4 sm:grid-cols-2">
        {regions.length > 0 && (
          <Field><select aria-label={t('web.teams.regionOf', { team: team.name })} className="rounded border px-1 py-1" value={team.regionId} disabled={busy} onChange={(e) => run(() => admin.moveTeam(team.id, e.target.value))}>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select></Field>
        )}
        <Field><select aria-label={t('web.teams.leaderOf', { team: team.name })} className="rounded border px-1 py-1" value={team.leaderUserId ?? ''} disabled={busy} onChange={(e) => run(() => admin.setTeamLeader(team.id, e.target.value || null))}>
          <option value="">{t('web.teams.noLeader')}</option>
          {members.filter((u) => u.roles.includes('Supervisor')).map((u) => (
            <option key={u.id} value={u.id}>{u.email ?? u.id}</option>
          ))}
        </select></Field>
      </div>
      <div className="space-y-2">
        <h4 className="font-semibold">{t('web.teams.members')} ({members.length})</h4>
        {members.map((u) => (
          <div key={u.id} className="tile flex items-center justify-between gap-3">
            <span className="min-w-0 break-all">{u.email ?? u.id}</span>
            <button aria-label={t('web.teams.removeFrom', { user: u.email ?? u.id, team: team.name })} className="shrink-0 px-2 text-red-700" disabled={busy} onClick={() => run(() => admin.removeMember(team.id, u.id))}>
              ×
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field><select aria-label={t('web.teams.addMemberTo', { team: team.name })} className="rounded border px-1 py-1" value={member} onChange={(e) => setMember(e.target.value)}>
          <option value="">{t('web.teams.addMember')}</option>
          {others.map((u) => (
            <option key={u.id} value={u.id}>
              {u.email ?? u.id}
              {u.teamName ? t('web.teams.nowIn', { team: u.teamName }) : ''}
            </option>
          ))}
        </select></Field>
        <button className="rounded border px-3 py-1" disabled={busy || !member} onClick={() => run(async () => { await admin.addMember(team.id, member); setMember('') })}>
          {t('web.action.add')}
        </button>
      </div>
    </div>
  )
}
