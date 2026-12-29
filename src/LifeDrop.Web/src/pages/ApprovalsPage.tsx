import { LoadState } from '../components/states.tsx'
import { useCallback, useState } from 'react'
import { approves, can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import { ApprovalList } from '../components/ApprovalList.tsx'
import { ApprovalQueue, type Waiting } from '../components/ApprovalQueue.tsx'
import { ApprovalRulesForm } from '../components/ApprovalRulesForm.tsx'
import { FormModal } from '../components/Modal.tsx'
import { moneyList } from '../components/money.ts'
import { PageHead } from '../components/PageHead.tsx'
import { Block, Figures, TabbedView, type Figure } from '../components/Planned.tsx'
import { useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { WorkApprovalList } from '../components/WorkApprovals.tsx'
import { t } from '../i18n.ts'

const kinds = [['po', 'purchase_order'], ['supplierPayment', 'supplier_payment']] as const
// Daily work that waits for somebody (step 5.170): who may do the work sees his own requests, who approves it sees all.
const work = [['journal', 'journal_voucher', Permissions.postJournals], ['discount', 'order_discount', Permissions.finalizeOrders], ['stock', 'stock_correction', [...Permissions.warehouseWork, ...Permissions.manageWarehouses]],
  ['unbatched', 'unbatched_handover', Permissions.warehouseWork]] as const
const when = iraqTime()

// The approvals page (design guide 4.23, plan step 5.163): everything that waits, then the purchase orders and the payments to suppliers with their steps, and the rules for a second person.
export function ApprovalsPage({ admin, me, pages, onOpen }: { admin: AdminApi; me: Me; pages: string[]; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState('all')
  const [rules, setRules] = useState(false)
  const [version, setVersion] = useState(0)
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const showAudit = can(me, ...Permissions.audit)
  const audit = useLoad(useCallback(async () => (showAudit ? (await admin.auditLogs({})).slice(0, 8) : null), [admin, showAudit]))
  const mine = work.filter(([, kind, asks]) => can(me, ...asks) || approves(me, kind))
  const sees = can(me, ...Permissions.readApprovals)
  const today = useLoad(useCallback(async () => { void version; return sees ? [await admin.approvalSummary()] : null }, [admin, sees, version])).data?.[0]
  const decided = (label: 'web.soon.approvedToday' | 'web.soon.rejectedToday', count?: number): Figure => ({ label: t(label), value: count ?? '…', note: t('web.approve.todayHint') })
  const more = waiting?.more ? '+' : ''
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.tab.approvals')} note={t('web.approve.subtitle')}>{sees && <button className="tool-button" onClick={() => setRules(true)}>{t('web.approve.rules')}</button>}</PageHead>
      <Figures items={[
        { label: t('web.dash.approvals'), value: waiting ? `${waiting.count}${more}` : '…', note: t('web.dash.approvalsHint') },
        { label: t('web.soon.valueWaiting'), value: waiting ? `${moneyList(waiting.value)}${more}` : '…', note: t('web.soon.valueWaitingHint') },
        ...(sees ? [decided('web.soon.approvedToday', today?.approvedToday), decided('web.soon.rejectedToday', today?.rejectedToday)] : []),
      ]} />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <TabbedView name="approvals" label={t('web.tab.approvals')} value={tab} onChange={setTab} items={[{ id: 'all', label: t('web.payments.all') }, ...(sees ? kinds.map(([id]) => ({ id, label: t(`web.soon.kind.${id}`) })) : []), ...mine.map(([id, kind]) => ({ id, label: t(`web.work.kind.${kind}`) }))]}>
            {mine.filter(([id]) => id === tab).map(([id, kind]) => <WorkApprovalList key={id} admin={admin} kind={kind} title={t(`web.work.kind.${kind}`)} onChanged={() => setVersion((v) => v + 1)} />)}
            {tab === 'all'
              ? <ApprovalQueue admin={admin} me={me} pages={pages} version={version} onOpen={onOpen} full onLoaded={setWaiting} />
              : kinds.filter(([id]) => id === tab).map(([id, kind]) => <ApprovalList key={id} admin={admin} me={me} kind={kind} title={t(`web.soon.kind.${id}`)} onChanged={() => setVersion((v) => v + 1)} onReview={pages.includes('purchasing') ? () => onOpen('purchasing') : undefined} />)}
          </TabbedView>
        </div>
        {showAudit && (
          <aside className="min-w-0 lg:col-span-4">
            <Block title={t('web.soon.latestEvents')}>
              <LoadState load={audit} empty={t('web.audit.none')} />
              <ul className="space-y-3 text-sm">
                {audit.data?.map((e) => (
                  <li key={e.id} className="border-s-2 border-brand-300 ps-3">
                    <div className="truncate font-medium"><bdi>{e.action}</bdi></div>
                    <div className="truncate text-xs text-slate-600"><bdi>{e.actorEmail ?? e.actorId}</bdi> · {when.format(new Date(e.occurredAt))}</div>
                  </li>
                ))}
              </ul>
              {pages.includes('audit') && <button className="tool-button text-sm" onClick={() => onOpen('audit')}>{t('web.tab.audit')}</button>}
            </Block>
          </aside>
        )}
      </div>
      {rules && <FormModal title={t('web.approve.rules')} onClose={() => setRules(false)}><ApprovalRulesForm admin={admin} me={me} /></FormModal>}
    </section>
  )
}
