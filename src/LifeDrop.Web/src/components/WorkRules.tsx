import { useCallback, useState } from 'react'
import { can, iraqToday, Permissions, type AdminApi, type Me, type WorkRule } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { Block } from './Planned.tsx'
import { LoadFailed, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

const byFinance: WorkRule['kind'][] = ['journal_voucher', 'order_discount', 'accounting_start']
const always: WorkRule['kind'][] = ['unbatched_handover', 'accounting_start']

/** Who has to agree to daily work, and the month the accounting starts in (plan step 5.170). Everybody may read it; roles are chosen by whoever manages them. */
export function WorkRules({ admin, me }: { admin: AdminApi; me: Me }) {
  const load = useLoad(useCallback(() => admin.workRules(), [admin]))
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!load.data) return <Skeleton />
  const manages = can(me, ...Permissions.assignRoles)
  const change = (kind: WorkRule['kind']) => manages || (byFinance.includes(kind) && can(me, ...Permissions.manageFinance))
  return (
    <>
      <Block title={t('web.work.rules')} hint={t('web.work.rulesHint')}>
        <div className="grid gap-4 lg:grid-cols-2">
          {load.data.rules.map((r) => <RuleForm key={r.kind} admin={admin} rule={r} roles={load.data!.roles} change={change(r.kind)} onSaved={load.reload} />)}
        </div>
      </Block>
      <Block title={t('web.work.start')} hint={t('web.work.startHint')}>
        <StartMonth admin={admin} planned={load.data.plannedStart} started={load.data.accountingStarted} change={manages || can(me, ...Permissions.manageFinance)} onSaved={load.reload} />
      </Block>
    </>
  )
}

function RuleForm({ admin, rule, roles, change, onSaved }: { admin: AdminApi; rule: WorkRule; roles: { id: string; name: string }[]; change: boolean; onSaved: () => void }) {
  const [required, setRequired] = useState(rule.required)
  const [above, setAbove] = useState(rule.above === null ? '' : String(rule.above))
  const [picked, setPicked] = useState(() => rule.roles.map((r) => r.id))
  const [saved, setSaved] = useState(false)
  const action = useAction(() => { setSaved(true); onSaved() })
  const limit = rule.kind === 'journal_voucher' ? 'web.work.aboveIqd' : rule.kind === 'order_discount' ? 'web.work.abovePercent' : null
  const number = above.trim() ? Number(above.replace(/,/g, '')) : null
  const wrong = number !== null && !(number > 0 && (rule.kind !== 'order_discount' || number < 100))
  const name = t(`web.work.kind.${rule.kind}`)
  const touch = () => setSaved(false)
  return (
    <form className="tile space-y-3 text-sm" aria-label={name} onSubmit={(e) => { e.preventDefault(); touch(); void action.run(() => admin.setWorkRule(rule.kind, { required, above: required && limit ? number : null, roleIds: picked })) }}>
      <h4 className="flex flex-wrap items-center gap-2 font-semibold">{name}{!always.includes(rule.kind) && <Badge tone={rule.required ? 'good' : 'neutral'}>{t(rule.required ? 'web.acc.on' : 'web.acc.off')}</Badge>}</h4>
      <p className="text-slate-600">{t(`web.work.hint.${rule.kind}`)}</p>
      {!always.includes(rule.kind) && <label className="flex items-center gap-2"><input type="checkbox" checked={required} disabled={!change} onChange={(e) => { setRequired(e.target.checked); touch() }} />{t('web.work.required')}</label>}
      {required && limit && <Field problem={wrong ? t('web.error.badData') : null}><input aria-label={t(limit)} inputMode="decimal" dir="ltr" disabled={!change} placeholder={t('web.work.alwaysAsked')} value={above} onChange={(e) => { setAbove(e.target.value); touch() }} /></Field>}
      <fieldset className="space-y-2" disabled={!change}>
        <legend className="font-medium">{t('web.work.who')}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {roles.map((r) => <label key={r.id} className="flex items-center gap-2"><input type="checkbox" checked={picked.includes(r.id)} onChange={(e) => { setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id)); touch() }} /><bdi>{r.name}</bdi></label>)}
        </div>
        {picked.length === 0 && <p className="text-xs text-slate-600">{t(`web.work.default.${rule.kind}`)}</p>}
      </fieldset>
      <p className={rule.approvers === 0 ? 'text-amber-800' : 'text-slate-600'}>{t('web.approve.people', { count: rule.approvers })}</p>
      {action.error && <p role="alert" className="text-red-700">{action.code === 'INVALID_STATE' ? t('web.work.nobody') : action.error}</p>}
      {saved && <p role="status" className="text-green-800">{t('web.approve.saved')}</p>}
      {change && <button className="tool-button bg-brand-700" disabled={action.busy || (required && wrong)}>{t('web.places.save')}</button>}
    </form>
  )
}

/** The next twelve months and the present one; a month that was chosen before stays in the list. */
function StartMonth({ admin, planned, started, change, onSaved }: { admin: AdminApi; planned: string | null; started: boolean; change: boolean; onSaved: () => void }) {
  const [month, setMonth] = useState(planned?.slice(0, 7) ?? '')
  const [saved, setSaved] = useState(false)
  const action = useAction(() => { setSaved(true); onSaved() })
  const today = iraqToday()
  const months = Array.from({ length: 13 }, (_, i) => { const n = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 + i; return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}` })
  const options = month && !months.includes(month) ? [month, ...months] : months
  if (started) return <p className="text-sm">{t('web.work.startedAlready')}</p>
  return (
    <form className="flex flex-wrap items-end gap-3 text-sm" aria-label={t('web.work.start')} onSubmit={(e) => { e.preventDefault(); setSaved(false); void action.run(() => admin.setPlannedStart(month ? `${month}-01` : null)) }}>
      <Field><select aria-label={t('web.work.startMonth')} disabled={!change} value={month} onChange={(e) => { setMonth(e.target.value); setSaved(false) }}>
        <option value="">{t('web.work.noMonth')}</option>{options.map((m) => <option key={m} value={m}>{m}</option>)}
      </select></Field>
      {change && <button className="tool-button bg-brand-700" disabled={action.busy}>{t('web.places.save')}</button>}
      {action.error && <p role="alert" className="w-full text-red-700">{action.error}</p>}
      {saved && <p role="status" className="w-full text-green-800">{t('web.c360.saved')}</p>}
    </form>
  )
}
