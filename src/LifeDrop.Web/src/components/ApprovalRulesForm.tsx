import { useCallback, useState } from 'react'
import { can, Permissions, type AdminApi, type ApprovalRules, type Me } from '../api/admin.ts'
import { moneyProblemKey, parseMoney } from '../pages/moneyInput.ts'
import { t } from '../i18n.ts'
import { Field } from './Field.tsx'
import { LoadFailed, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

/** When a second person has to approve: off, always, or above an amount. Without the permission to manage the finances it is only read. */
export function ApprovalRulesForm({ admin, me }: { admin: AdminApi; me: Me }) {
  const load = useLoad(useCallback(async () => [await admin.approvalRules()], [admin]))
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  const rules = load.data?.[0]
  if (!rules) return <Skeleton />
  const change = can(me, ...Permissions.manageFinance)
  return (
    <div className="space-y-5 text-sm">
      <p className="text-slate-600">{t('web.approve.rulesHint')}</p>
      <p>{t('web.approve.people', { count: rules.approvers })}</p>
      {rules.approvers < 2 && <p role="note" className="rounded-lg bg-amber-100 px-4 py-3 text-amber-800">{t('web.approve.needTwo')}</p>}
      {rules.rules.map((r) => <RuleForm key={r.kind} admin={admin} rule={r} approvers={rules.approvers} change={change} />)}
    </div>
  )
}

function RuleForm({ admin, rule, approvers, change }: { admin: AdminApi; rule: ApprovalRules['rules'][number]; approvers: number; change: boolean }) {
  const [second, setSecond] = useState(rule.secondLevel)
  const [above, setAbove] = useState(rule.aboveIqd === null ? '' : String(rule.aboveIqd))
  const [saved, setSaved] = useState(false)
  const action = useAction(() => setSaved(true))
  const typed = above.trim() ? parseMoney(above, 'IQD') : { value: undefined, problem: undefined }
  const name = t(`web.approve.waiting.${rule.kind}`)
  return (
    <form className="tile space-y-3" aria-label={name} onSubmit={(e) => { e.preventDefault(); setSaved(false); void action.run(() => admin.setApprovalRule(rule.kind, { secondLevel: second, aboveIqd: typed.value ?? null })) }}>
      <h3 className="font-semibold">{name}</h3>
      <label className="flex items-center gap-2"><input type="checkbox" checked={second} disabled={!change || (approvers < 2 && !second)} onChange={(e) => { setSecond(e.target.checked); setSaved(false) }} />{t('web.approve.second')}</label>
      {second && <div><Field problem={typed.problem ? t(moneyProblemKey(typed.problem), { currency: 'IQD' }) : null}><input aria-label={t('web.approve.above')} inputMode="decimal" dir="ltr" disabled={!change} value={above} onChange={(e) => { setAbove(e.target.value); setSaved(false) }} /></Field>
        <p className="mt-1 text-xs text-slate-600">{t('web.approve.aboveHint')}</p></div>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      {saved && <p role="status" className="text-green-800">{t('web.approve.saved')}</p>}
      {change && <button className="tool-button bg-brand-700" disabled={action.busy || Boolean(typed.problem)}>{t('web.places.save')}</button>}
    </form>
  )
}
