import { useCallback, useState, type FormEvent } from 'react'
import { can, Permissions, type AdminApi, type GlAccount, type Me } from '../api/admin.ts'
import { Badge } from '../components/Badge.tsx'
import { Field } from '../components/Field.tsx'
import { accountLabel, accountName, accountTree } from '../components/ledger.ts'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, PageHead } from '../components/PageHead.tsx'
import { EmptyState, LoadState } from '../components/states.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { t } from '../i18n.ts'

/** The chart of accounts (plan step 5.148): the accounts of the program and the ones the finance manager adds below its groups. */
export function AccountsPage({ admin, me, onLedger }: { admin: AdminApi; me: Me; onLedger: (accountId: string) => void }) {
  const manage = can(me, ...Permissions.manageFinance)
  const list = useLoad(useCallback(() => admin.glAccounts(), [admin]))
  const [editing, setEditing] = useState<GlAccount | 'new' | null>(null)
  const [text, setText] = useState('')
  const wanted = text.trim().toLocaleLowerCase()
  const rows = accountTree(list.data ?? []).filter(({ account }) => accountLabel(account).toLocaleLowerCase().includes(wanted))
  const done = () => { setEditing(null); list.reload() }
  return (
    <section className="space-y-6 p-6">
      <PageHead title={t('web.tab.accounts')} note={t('web.gl.accountsNote')}>{manage && list.data && <AddButton label={t('web.gl.newAccount')} onClick={() => setEditing('new')} />}</PageHead>
      <div className="toolbar"><Field><input type="search" aria-label={t('web.gl.accountSearch')} value={text} onChange={(e) => setText(e.target.value)} /></Field></div>
      <LoadState load={list} />
      {list.data && rows.length === 0 && <EmptyState text={t('web.gl.accountNone')} action={{ label: t('web.state.clearFilters'), onClick: () => setText('') }} />}
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.tab.accounts')}>
          <thead><tr><th>{t('web.gl.name')}</th><th className="max-sm:hidden">{t('web.gl.type')}</th><th className="max-sm:hidden">{t('web.daily.currency')}</th><th>{t('web.payments.status')}</th><th /></tr></thead>
          <tbody>{rows.map(({ account: a, depth }) => (
            <tr key={a.id} className={a.isGroup ? 'font-semibold' : ''}>
              <td style={{ paddingInlineStart: `${0.75 + (wanted ? 0 : depth) * 1.5}rem` }}>{accountLabel(a)}</td>
              <td className="max-sm:hidden">{t(`web.gl.type.${a.type}`)}</td><td className="max-sm:hidden">{a.isGroup ? '' : a.currency ?? t('web.gl.anyCurrency')}</td>
              <td><span className="flex flex-wrap gap-1">
                <Badge tone={a.isActive ? 'good' : 'neutral'}>{t(a.isActive ? 'web.gl.active' : 'web.gl.inactive')}</Badge>
                {a.isGroup && <Badge tone="info">{t('web.gl.group')}</Badge>}
                {!a.manualPosting && <Badge>{t('web.gl.programOnly')}</Badge>}
              </span></td>
              <td><span className="flex flex-wrap gap-1">
                <button className="tool-button" aria-label={t('web.gl.openLedger', { code: a.code })} onClick={() => onLedger(a.id)}>{t('web.gl.ledger')}</button>
                {manage && <button className="tool-button" aria-label={t('web.gl.editAccount', { code: a.code })} onClick={() => setEditing(a)}>{t('web.gl.edit')}</button>}
              </span></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {editing && (
        <FormModal title={editing === 'new' ? t('web.gl.newAccount') : t('web.gl.editAccount', { code: editing.code })} onClose={() => setEditing(null)}>
          {editing === 'new' ? <NewAccount admin={admin} accounts={list.data ?? []} onDone={done} /> : <EditAccount admin={admin} account={editing} onDone={done} />}
        </FormModal>
      )}
    </section>
  )
}

function NewAccount({ admin, accounts, onDone }: { admin: AdminApi; accounts: GlAccount[]; onDone: () => void }) {
  const [value, setValue] = useState({ code: '', name: '', parentId: '', isGroup: false, currency: '' })
  const action = useAction()
  const codeGood = /^[0-9]{3,10}$/.test(value.code.trim())
  async function submit(event: FormEvent) {
    event.preventDefault()
    const account = { code: value.code.trim(), name: value.name.trim(), parentId: value.parentId, isGroup: value.isGroup, currency: value.isGroup ? null : value.currency || null }
    if (await action.run(() => admin.createGlAccount(account))) onDone()
  }
  return (
    <form className="grid gap-4 text-sm" onSubmit={(e) => void submit(e)}>
      <Field><select aria-label={t('web.gl.parent')} required value={value.parentId} onChange={(e) => setValue({ ...value, parentId: e.target.value })}>
        <option value="">—</option>
        {accountTree(accounts).filter(({ account }) => account.isGroup && account.isActive).map(({ account }) => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
      </select></Field>
      <Field problem={value.code.trim() && !codeGood ? t('web.gl.codeProblem') : null}><input aria-label={t('web.gl.code')} inputMode="numeric" dir="ltr" maxLength={10} required value={value.code} onChange={(e) => setValue({ ...value, code: e.target.value })} /></Field>
      <Field><input aria-label={t('web.gl.name')} maxLength={120} required value={value.name} onChange={(e) => setValue({ ...value, name: e.target.value })} /></Field>
      <label className="flex items-center gap-2"><input type="checkbox" checked={value.isGroup} onChange={(e) => setValue({ ...value, isGroup: e.target.checked })} />{t('web.gl.isGroup')}</label>
      {!value.isGroup && <Field><select aria-label={t('web.daily.currency')} value={value.currency} onChange={(e) => setValue({ ...value, currency: e.target.value })}>
        <option value="">{t('web.gl.anyCurrency')}</option><option>IQD</option><option>USD</option>
      </select></Field>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div><button className="tool-button bg-brand-700" disabled={action.busy || !codeGood || !value.name.trim() || !value.parentId}>{t('web.places.save')}</button></div>
    </form>
  )
}

function EditAccount({ admin, account, onDone }: { admin: AdminApi; account: GlAccount; onDone: () => void }) {
  const [name, setName] = useState(account.name ?? '')
  const [active, setActive] = useState(account.isActive)
  const action = useAction()
  const system = account.systemKey !== null
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await action.run(async () => (await admin.updateGlAccount(account.id, name.trim() || null, active), true))) onDone()
  }
  return (
    <form className="grid gap-4 text-sm" onSubmit={(e) => void submit(e)}>
      <Field><input aria-label={t('web.gl.name')} maxLength={120} required={!system} value={name} onChange={(e) => setName(e.target.value)} /></Field>
      {system && <p className="text-slate-600">{t('web.gl.builtInName', { name: accountName(null, account.systemKey) })}</p>}
      {!system && <label className="flex items-center gap-2"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />{t('web.gl.active')}</label>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div><button className="tool-button bg-brand-700" disabled={action.busy || (!system && !name.trim())}>{t('web.places.save')}</button></div>
    </form>
  )
}
