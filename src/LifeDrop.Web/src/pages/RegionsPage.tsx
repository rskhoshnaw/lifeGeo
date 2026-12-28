import { Plus } from 'lucide-react'
import { askValue } from '../components/ask.tsx'
import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, PageHead } from '../components/PageHead.tsx'
import { Loaded } from '../components/States.tsx'
import { useCallback, useState, type FormEvent } from 'react'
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
  const [team, setTeam] = useState<{ name: string; region: string } | null>(null)   // the form of a new team
  const [member, setMember] = useState<Record<string, string>>({})
  const manageRegions = can(me, ...Permissions.manageRegions)

  async function addRegion() {
    const name = await askValue(t('web.regions.newName'))
    if (name) void action.run(() => admin.createRegion(name))
  }

  function addTeam(e: FormEvent) {
    e.preventDefault()
    if (team?.name.trim() && team.region) void action.run(async () => (await admin.createTeam(team.name.trim(), team.region), setTeam(null)))
  }

  const regionLabel = (id: string) => regions.data?.find((r: Region) => r.id === id)?.name ?? id
  return (
    <section className="space-y-6 p-6 text-sm">
      <PageHead title={t('web.tab.regions')}>
        {manageRegions && <button className="tool-button" onClick={() => void addRegion()}><Plus className="size-4" aria-hidden="true" />{t('web.regions.add')}</button>}
        {canManageTeams && regions.data && regions.data.length > 0 && <AddButton label={t('web.teams.add')} onClick={() => setTeam({ name: '', region: '' })} />}
      </PageHead>
      {!team && action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-3">
          <h3 className="text-lg font-semibold">{t('web.regions.title')}</h3>
          <Loaded load={regions} none={t('web.regions.none')}>{(all) => (
            <div className="table-scroll"><table className="w-full">
              <thead><tr><th>{t('web.teams.region')}</th>{canTeams && <th>{t('web.regions.count')}</th>}{manageRegions && <th>{t('web.places.hidePrices')}</th>}</tr></thead>
              <tbody>
                {all.map((region: Region) => (
                  <tr key={region.id}>
                    <td>{region.name}</td>
                    {canTeams && <td>{teams.data?.filter((x) => x.regionId === region.id).length ?? '—'}</td>}
                    {manageRegions && <td><input type="checkbox" aria-label={`${t('web.regions.hidePrices')}: ${region.name}`} title={t('web.regions.hidePrices')} checked={!!region.hidePrices} disabled={action.busy} onChange={(e) => void action.run(() => admin.setRegionHidePrices(region.id, e.target.checked))} /></td>}
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}</Loaded>
        </div>
        {canTeams && (
          <div className="min-w-0 space-y-3 xl:col-span-2">
            <h3 className="text-lg font-semibold">{t('web.teams.title')}</h3>
            <Loaded load={teams} none={t('web.teams.none')}>{(all) => (
              <div className="grid gap-4 md:grid-cols-2">
                {all.map((x) => {
                  const members = (users.data ?? []).filter((u) => u.teamId === x.id)
                  const others = (users.data ?? []).filter((u) => u.teamId !== x.id)
                  return (
                    <article key={x.id} aria-label={x.name} className="panel min-w-0 space-y-4 p-5">
                      <div>
                        <h4 className="text-base font-semibold">{x.name}</h4>
                        <p className="text-slate-600">{regionLabel(x.regionId)}</p>
                        <p className="text-slate-600">{t('web.teams.leader')}: {x.leaderEmail ?? t('web.teams.noLeader')}</p>
                      </div>
                      {canManageTeams && (
                        <>
                          <div className="grid gap-3 sm:grid-cols-2">
                            {regions.data && <Field><select aria-label={t('web.teams.regionOf', { team: x.name })} value={x.regionId} disabled={action.busy} onChange={(e) => void action.run(() => admin.moveTeam(x.id, e.target.value))}>
                              {regions.data.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                            </select></Field>}
                            <Field><select aria-label={t('web.teams.leaderOf', { team: x.name })} value={x.leaderUserId ?? ''} disabled={action.busy} onChange={(e) => void action.run(() => admin.setTeamLeader(x.id, e.target.value || null))}>
                              <option value="">{t('web.teams.noLeader')}</option>
                              {members.filter((u) => u.roles.includes('Supervisor')).map((u) => <option key={u.id} value={u.id}>{u.email ?? u.id}</option>)}
                            </select></Field>
                          </div>
                          <div className="space-y-2">
                            <p className="font-medium">{t('web.teams.members')} ({members.length})</p>
                            <div className="flex flex-wrap gap-2">
                              {members.map((u) => (
                                <span key={u.id} className="inline-flex min-w-0 items-center gap-1 rounded-full bg-slate-100 ps-3">
                                  <span className="truncate">{u.email ?? u.id}</span>
                                  <button aria-label={t('web.teams.removeFrom', { user: u.email ?? u.id, team: x.name })} className="grid size-8 place-items-center text-red-700" disabled={action.busy} onClick={() => void action.run(() => admin.removeMember(x.id, u.id))}>×</button>
                                </span>
                              ))}
                            </div>
                            <div className="flex flex-wrap items-end gap-2">
                              <Field><select aria-label={t('web.teams.addMemberTo', { team: x.name })} value={member[x.id] ?? ''} onChange={(e) => setMember({ ...member, [x.id]: e.target.value })}>
                                <option value="">{t('web.teams.addMember')}</option>
                                {others.map((u) => <option key={u.id} value={u.id}>{u.email ?? u.id}{u.teamName ? t('web.teams.nowIn', { team: u.teamName }) : ''}</option>)}
                              </select></Field>
                              <button className="border px-3 py-1" disabled={action.busy || !member[x.id]} onClick={() => void action.run(async () => { await admin.addMember(x.id, member[x.id]!); setMember({ ...member, [x.id]: '' }) })}>{t('web.action.add')}</button>
                            </div>
                          </div>
                        </>
                      )}
                    </article>
                  )
                })}
              </div>
            )}</Loaded>
          </div>
        )}
      </div>
      {team && regions.data && (
        <FormModal title={t('web.teams.add')} onClose={() => setTeam(null)}>
          <form onSubmit={addTeam} className="space-y-4">
            {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
            <Field wide><input aria-label={t('web.teams.newName')} value={team.name} onChange={(e) => setTeam({ ...team, name: e.target.value })} /></Field>
            <Field wide><select aria-label={t('web.teams.regionOfNew')} value={team.region} onChange={(e) => setTeam({ ...team, region: e.target.value })}>
              <option value="">{t('web.teams.chooseRegion')}</option>
              {regions.data.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select></Field>
            <div className="text-end"><button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !team.name.trim() || !team.region}>{t('web.places.save')}</button></div>
          </form>
        </FormModal>
      )}
    </section>
  )
}
