import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Field } from '../components/Field.tsx'
import { askReason } from '../components/ask.tsx'
import { LoadState } from '../components/states.tsx'
import { useCallback, useState, type FormEvent } from 'react'
import { AdminApi, can, iraqToday, Permissions, type FollowUp, type Me } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { useAction, useLoad } from '../components/useLoad.ts'

const filters = ['', 'pending', 'in_progress', 'completed', 'cancelled']

// Follow-ups (plan step 2.8): reminders for customers with a due day and one responsible user. Reps change the status in the app; here everybody sees the list
// they may read, makes a new one, and managers cancel or give one to somebody else in their area. "Overdue" is worked out by the server.
export function FollowUpsPage({ admin, me, startNew = false }: { admin: AdminApi; me: Me; startNew?: boolean }) {
  const [status, setStatus] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const list = useLoad(useCallback(() => admin.followUps(status, overdueOnly), [admin, status, overdueOnly]))
  const manage = can(me, ...Permissions.manageFollowUps)
  const users = useLoad(useCallback(() => (manage ? admin.users().catch(() => []) : Promise.resolve([])), [admin, manage]))
  const [edit, setEdit] = useState<{ of: FollowUp; subject: string; due: string; assignee: string } | null>(null)
  const [creating, setCreating] = useState(startNew)
  const action = useAction(() => {
    setEdit(null)
    list.reload()
  })

  async function cancel(f: FollowUp) {
    const reason = await askReason(t('web.followups.cancelAction', { subject: f.subject }), t('web.followups.reasonPrompt'), { confirm: t('web.ask.cancelIt') })
    if (reason) void action.run(() => admin.cancelFollowUp(f.id, reason))
  }

  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.followups.title')}>
        {can(me, ...Permissions.createFollowUps) && <AddButton label={t('web.c360.newFollowUp')} onClick={() => setCreating(true)} />}
      </PageHead>
      <div className="toolbar">
        <Field><select aria-label={t('web.followups.filter')} className="rounded border px-2 py-1 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
          {filters.map((f) => (
            <option key={f} value={f}>
              {f === '' ? t('web.followups.all') : t(`web.followups.status.${f}` as TextKey)}
            </option>
          ))}
        </select></Field>
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
          {t('web.followups.overdueOnly')}
        </label>
      </div>
      {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
      {creating && (
        <FormModal title={t('web.c360.newFollowUp')} wide onClose={() => setCreating(false)}>
          <NewFollowUp admin={admin} manage={manage} users={users.data ?? []} onCreated={() => { setCreating(false); list.reload() }} />
        </FormModal>
      )}
      {edit && (
        <FormModal title={t('web.followups.editAction', { subject: edit.of.subject })} onClose={() => setEdit(null)}>
          <div className="space-y-4 text-sm">
            {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Field wide><input aria-label={t('web.followups.subject')} maxLength={200} value={edit.subject} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} /></Field>
              <Field><input type="date" aria-label={t('web.followups.due')} min={edit.of.dueDate < iraqToday() ? edit.of.dueDate : iraqToday()} value={edit.due} onChange={(e) => e.target.value && setEdit({ ...edit, due: e.target.value })} /></Field>
              <button className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy || edit.subject.trim() === ''} onClick={() => void action.run(() => admin.editFollowUp(edit.of.id, edit.subject.trim(), edit.due))}>{t('web.followups.saveEdit')}</button>
            </div>
            {manage && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-4">
                <Field wide>
                  <select aria-label={t('web.followups.assignee')} value={edit.assignee} onChange={(e) => setEdit({ ...edit, assignee: e.target.value })}>
                    <option value="">{t('web.followups.chooseAssignee')}</option>
                    {(users.data ?? []).filter((u) => u.id !== edit.of.assigneeId).map((u) => <option key={u.id} value={u.id}>{u.email ?? u.id}</option>)}
                  </select>
                </Field>
                <button className="border px-4 py-2" disabled={action.busy || !edit.assignee} onClick={() => void action.run(() => admin.reassignFollowUp(edit.of.id, edit.assignee))}>{t('web.followups.reassign')}</button>
              </div>
            )}
          </div>
        </FormModal>
      )}
      <LoadState load={list} empty={t('web.followups.none')} action={status || overdueOnly ? { label: t('web.state.clearFilters'), onClick: () => { setStatus(''); setOverdueOnly(false) } } : undefined} />
      {list.data && list.data.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-2">{t('web.followups.subject')}</th>
              <th>{t('web.followups.customer')}</th>
              <th>{t('web.followups.due')}</th>
              <th>{t('web.followups.assignee')}</th>
              <th>{t('web.followups.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.data.map((f) => {
              const open = f.status === 'pending' || f.status === 'in_progress'
              return (
                <tr key={f.id} className="border-b align-top">
                  <td className="py-2">{f.subject}</td>
                  <td>
                    {f.customerCode} · {f.customerName}
                  </td>
                  <td>
                    {f.dueDate}
                    {f.isOverdue && <strong className="text-red-700"> · {t('web.followups.overdue')}</strong>}
                  </td>
                  <td>{f.assigneeEmail ?? f.assigneeId}</td>
                  <td>
                    <Status value={f.status}>{t(`web.followups.status.${f.status}` as TextKey)}</Status>
                    {f.resultNote ? ` · ${f.resultNote}` : ''}
                    {f.cancelReason ? ` · ${f.cancelReason}` : ''}
                  </td>
                  <td className="space-x-2 py-2 text-end">
                    {open && (manage || f.createdBy === me.id) && (
                      <button className="rounded border px-2 py-1" aria-label={t('web.followups.editAction', { subject: f.subject })} onClick={() => setEdit({ of: f, subject: f.subject, due: f.dueDate, assignee: '' })}>
                        {t('web.followups.edit')}
                      </button>
                    )}
                    {manage && open && (
                      <button className="rounded border px-2 py-1 text-red-700" aria-label={t('web.followups.cancelAction', { subject: f.subject })} disabled={action.busy} onClick={() => cancel(f)}>
                        {t('web.followups.cancel')}
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}
    </section>
  )
}

// `fixedCustomer`: the form is for this customer only (opened from the customer's file).
export function NewFollowUp({ admin, manage, users, onCreated, fixedCustomer }: { admin: AdminApi; manage: boolean; users: { id: string; email: string | null }[]; onCreated: () => void; fixedCustomer?: { id: string; code: string; name: string } }) {
  const customers = useLoad(useCallback(() => admin.customers(), [admin]))
  const [customer, setCustomer] = useState(fixedCustomer?.id ?? '')
  const [subject, setSubject] = useState('')
  const [due, setDue] = useState(iraqToday())
  const [assignee, setAssignee] = useState('')
  // One reference per form: a retry of a lost answer does not make a second follow-up.
  const [clientRef, setClientRef] = useState(() => crypto.randomUUID())
  const action = useAction()
  const ready = customer !== '' && subject.trim() !== '' && due >= iraqToday()

  async function save(e: FormEvent) {
    e.preventDefault()
    await action.run(async () => {
      await admin.createFollowUp({ customerId: customer, subject: subject.trim(), dueDate: due, assigneeId: assignee || null, clientRef })
      setSubject('')
      setCustomer(fixedCustomer?.id ?? '')
      setAssignee('')
      setClientRef(crypto.randomUUID())
      onCreated()
    })
  }

  return (
    <form onSubmit={(e) => void save(e)} className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{t('web.followups.new')}</h3>
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Field><select aria-label={t('web.followups.customer')} required className="rounded border px-2 py-1" disabled={!!fixedCustomer} value={customer} onChange={(e) => setCustomer(e.target.value)}>
          {!fixedCustomer && <option value="">{t('web.followups.chooseCustomer')}</option>}
          {(fixedCustomer ? [fixedCustomer] : (customers.data ?? [])).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.name}
            </option>
          ))}
        </select></Field>
        <Field wide><input aria-label={t('web.followups.subject')} required className="w-64 rounded border px-2 py-1" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field><input type="date" aria-label={t('web.followups.due')} className="rounded border px-2 py-1" min={iraqToday()} value={due} onChange={(e) => e.target.value && setDue(e.target.value)} /></Field>
        {manage && (
          <Field><select aria-label={t('web.followups.chooseAssignee')} className="rounded border px-2 py-1" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">{t('web.followups.chooseAssignee')}</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.email ?? u.id}
              </option>
            ))}
          </select></Field>
        )}
        <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={!ready || action.busy}>
          {t('web.followups.save')}
        </button>
      </div>
    </form>
  )
}
