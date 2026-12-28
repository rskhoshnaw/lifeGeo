import { useCallback, useState } from 'react'
import { CircleCheck, Clock } from 'lucide-react'
import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { ApprovalQueue, type Waiting } from '../components/ApprovalQueue.tsx'
import { moneyList } from '../components/money.ts'
import { Block, EmptyTable, Figures, NotYet, OpenForm, PlannedForm, PlannedHead, TabbedView } from '../components/Planned.tsx'
import { forms, type FormDef } from '../components/plannedForms.ts'
import { useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { t, type TextKey } from '../i18n.ts'

const kinds = ['po', 'supplierPayment', 'journal', 'discount', 'adjustment'] as const
const when = iraqTime()

// The approvals page (design guide 4.23, docs/PLANNED-FEATURES.md): what already needs a decision works with the existing routes; the two-level chain and its limits have no server side yet.
export function ApprovalsPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState('all')
  const [form, setForm] = useState<FormDef | null>(null)
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const showAudit = can(me, ...Permissions.audit)
  const audit = useLoad(useCallback(async () => (showAudit ? (await admin.auditLogs({})).slice(0, 8) : null), [admin, showAudit]))
  const more = waiting?.more ? '+' : ''
  return (
    <section className="space-y-6 p-6">
      <PlannedHead title={t('web.tab.approvals')} missing={t('web.soon.approvals')}><OpenForm form={forms.approvalLimits} onOpen={setForm} /></PlannedHead>
      <Figures items={[
        { label: t('web.dash.approvals'), value: waiting ? `${waiting.count}${more}` : '…', note: t('web.dash.approvalsHint') },
        { label: t('web.soon.valueWaiting'), value: waiting ? `${moneyList(waiting.value)}${more}` : '…', note: t('web.soon.valueWaitingHint') },
        { label: t('web.soon.approvedToday') },
        { label: t('web.soon.rejectedToday') },
      ]} />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <TabbedView name="approvals" label={t('web.tab.approvals')} value={tab} onChange={setTab} items={[{ id: 'all', label: t('web.payments.all') }, ...kinds.map((k) => ({ id: k, label: t(`web.soon.kind.${k}`) }))]}>
            {tab === 'all'
              ? <ApprovalQueue admin={admin} me={me} pages={pages} version={0} onOpen={onOpen} full onLoaded={setWaiting} />
              : <ChainPreview title={t(`web.soon.kind.${tab}` as TextKey)} />}
          </TabbedView>
        </div>
        {showAudit && (
          <aside className="min-w-0 lg:col-span-4">
            <Block title={t('web.soon.latestEvents')}>
              {audit.error && <p role="alert" className="text-sm text-red-700">{audit.error}</p>}
              {audit.data?.length === 0 && <p className="text-sm text-slate-600">{t('web.audit.none')}</p>}
              <ul className="space-y-3 text-sm">
                {audit.data?.map((e) => (
                  <li key={e.id} className="border-s-2 border-brand-300 ps-3">
                    <div className="font-medium" dir="ltr"><span className="block truncate text-start">{e.action}</span></div>
                    <div className="truncate text-xs text-slate-600"><bdi>{e.actorEmail ?? e.actorId}</bdi> · {when.format(new Date(e.occurredAt))}</div>
                  </li>
                ))}
              </ul>
              {pages.includes('audit') && <button className="tool-button text-sm" onClick={() => onOpen('audit')}>{t('web.tab.audit')}</button>}
            </Block>
          </aside>
        )}
      </div>
      {form && <PlannedForm form={form} onClose={() => setForm(null)} />}
    </section>
  )
}

const steps: TextKey[] = ['web.soon.stepSent', 'web.soon.step1', 'web.soon.step2']
function ChainPreview({ title }: { title: string }) {
  return (
    <Block title={title} hint={t('web.soon.chainHint')}>
      <ol className="tile grid gap-3 sm:grid-cols-3">
        {steps.map((s, i) => <li key={s} className="flex items-center gap-2 text-sm">{i === 0 ? <CircleCheck className="size-4 shrink-0 text-slate-500" aria-hidden="true" /> : <Clock className="size-4 shrink-0 text-slate-500" aria-hidden="true" />}{t(s)}</li>)}
      </ol>
      <EmptyTable label={title} columns={['web.payments.number', 'web.soon.requestedBy', 'web.payments.amount', 'web.returns.reason', 'web.payments.status']} />
      <NotYet labels={[t('web.action.approve'), t('web.action.reject')]} />
    </Block>
  )
}
