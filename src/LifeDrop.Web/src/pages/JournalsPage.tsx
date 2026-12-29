import { useCallback, useState, type FormEvent } from 'react'
import { ArrowRight, Plus, X } from 'lucide-react'
import { can, iraqToday, journalPageSize, Permissions, type AdminApi, type GlAccount, type JournalDraft, type JournalEntry, type Me } from '../api/admin.ts'
import { ask, confirmAction } from '../components/ask.tsx'
import { Badge } from '../components/Badge.tsx'
import { Field } from '../components/Field.tsx'
import { accountLabel, accountTree, entryKind, takesVoucher, voucherTotals } from '../components/ledger.ts'
import { FormModal } from '../components/Modal.tsx'
import { amount, money } from '../components/money.ts'
import { AddButton, Card, Facts, LoadMore, PageHead } from '../components/PageHead.tsx'
import { LoadFailed, LoadState, Skeleton } from '../components/states.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { iraqTime } from '../components/when.ts'
import { journalSheet } from '../components/documentData.ts'
import { PaperButton } from '../components/PaperButton.tsx'
import { SendForApproval } from '../components/WorkApprovals.tsx'
import { t, type TextKey } from '../i18n.ts'
import { moneyProblemKey, parseMoney } from './moneyInput.ts'

const noFilter = { from: '', to: '', q: '' }

/** Journal vouchers (plan step 5.148, docs/ERP-DESIGN.md): drafts, posted entries and their reversal. */
export function JournalsPage({ admin, me, startNew = false }: { admin: AdminApi; me: Me; startNew?: boolean }) {
  return <section className="space-y-6 p-6"><Journals admin={admin} me={me} startNew={startNew} page /></section>
}

/** The same list also stands in a tab of the accounting overview. */
export function Journals({ admin, me, startNew = false, page = false }: { admin: AdminApi; me: Me; startNew?: boolean; page?: boolean }) {
  const mayPost = can(me, ...Permissions.postJournals)
  const [editing, setEditing] = useState<JournalDraft | 'new' | null>(startNew && mayPost ? 'new' : null)
  const [open, setOpen] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [typed, setTyped] = useState(noFilter)
  const [filter, setFilter] = useState(noFilter)
  const [older, setOlder] = useState<JournalEntry[]>([])
  const [full, setFull] = useState(true)   // whether the last page read was a full one, so there may be more
  const drafts = useLoad(useCallback(() => admin.journalDrafts(), [admin]))
  const first = useLoad(useCallback(() => admin.journals(filter), [admin, filter]))
  const more = useAction()
  const rows = [...(first.data ?? []), ...older]
  const filtered = filter !== noFilter

  const show = (next: typeof noFilter) => { setOlder([]); setFull(true); setFilter(next) }
  const next = async () => {
    const got = await more.run(() => admin.journals(filter, rows[rows.length - 1]!.seq))
    if (got) { setOlder([...older, ...got]); setFull(got.length === journalPageSize) }
  }
  const changed = (text: string | null) => { setEditing(null); setOpen(null); setMessage(text); setOlder([]); setFull(true); drafts.reload(); first.reload() }

  if (editing) return <VoucherForm admin={admin} draft={editing === 'new' ? null : editing} onDone={changed} />
  const add = mayPost && <AddButton label={t('web.soon.newJournal')} onClick={() => { setMessage(null); setEditing('new') }} />
  return (
    <>
      {page ? <PageHead title={t('web.tab.journals')} note={t('web.gl.journalsNote')}>{add}</PageHead> : <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><p className="text-slate-600">{t('web.gl.journalsNote')}</p>{add}</div>}
      {message && <p role="status" className="tile text-sm text-green-800">{message}</p>}
      {drafts.error && <LoadFailed message={drafts.error} onRetry={drafts.reload} />}
      {drafts.data && drafts.data.length > 0 && (
        <Card title={t('web.gl.drafts')}>
          <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.gl.drafts')}>
            <thead><tr>{mayPost && <th />}<th>{t('web.payments.date')}</th><th>{t('web.gl.description')}</th><th>{t('web.soon.sectionLines')}</th><th>{t('web.acc.by')}</th></tr></thead>
            <tbody>{drafts.data.map((d) => (
              <tr key={d.id}>
                {mayPost && <td><button className="tool-button whitespace-nowrap" onClick={() => { setMessage(null); setEditing(d) }}>{t('web.gl.openDraft')}</button></td>}
                <td><bdi dir="ltr" className="whitespace-nowrap">{d.date}</bdi></td><td>{[d.description, d.reference].filter(Boolean).join(' · ') || '—'}</td><td>{t('web.gl.lineCount', { count: d.lines.length })}</td>
                <td><bdi dir="ltr">{d.createdBy ?? '—'}</bdi></td>
              </tr>
            ))}</tbody>
          </table></div>
        </Card>
      )}
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); show({ ...typed }) }}>
        <Field><input type="search" aria-label={t('web.gl.search')} maxLength={100} value={typed.q} onChange={(e) => setTyped({ ...typed, q: e.target.value })} /></Field>
        <Field><input type="date" aria-label={t('web.acc.from')} value={typed.from} max={typed.to || undefined} onChange={(e) => setTyped({ ...typed, from: e.target.value })} /></Field>
        <Field><input type="date" aria-label={t('web.acc.to')} value={typed.to} min={typed.from || undefined} onChange={(e) => setTyped({ ...typed, to: e.target.value })} /></Field>
        <button className="tool-button">{t('web.action.search')}</button>
        {filtered && <button type="button" className="tool-button" onClick={() => { setTyped(noFilter); show(noFilter) }}>{t('web.state.clearFilters')}</button>}
      </form>
      <LoadState load={first} empty={t(filtered ? 'web.gl.noneFound' : 'web.gl.none')} />
      {rows.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start text-sm" aria-label={t('web.tab.journals')}>
          <thead><tr><th>{t('web.payments.number')}</th><th>{t('web.payments.date')}</th><th>{t('web.gl.total')}</th><th>{t('web.gl.description')}</th><th>{t('web.gl.kind')}</th><th>{t('web.payments.status')}</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td><button className="font-semibold whitespace-nowrap text-brand-800 underline" onClick={() => { setMessage(null); setOpen(r.id) }}><bdi dir="ltr">{r.number}</bdi></button></td>
              <td><bdi dir="ltr" className="whitespace-nowrap">{r.date}</bdi></td><td className="whitespace-nowrap">{money(r.total, 'IQD')}</td><td>{[r.description, r.kind === 'reversal' ? null : r.reference].filter(Boolean).join(' · ') || '—'}</td>
              <td>{entryKind(r)}</td><td><Links entry={r} /></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {more.error && <p role="alert" className="text-sm text-red-700">{more.error}</p>}
      {full && rows.length >= journalPageSize && <LoadMore count={rows.length} busy={more.busy} onClick={() => void next()} />}
      {open && <EntryWindow key={open} admin={admin} id={open} mayPost={mayPost} onOpen={setOpen} onClose={() => setOpen(null)} onReversed={(number) => changed(t('web.gl.posted', { number: ltr(number) }))} />}
    </>
  )
}

const ltr = (text: string) => `\u2066${text}\u2069`

/** What a reversal and the voucher it corrects say about each other; with `onOpen` the number opens the other one. */
function Links({ entry, onOpen }: { entry: JournalEntry; onOpen?: (id: string) => void }) {
  const other: [string, string] | null = entry.reversedById ? [entry.reversedById, t('web.gl.reversedBy', { number: ltr(entry.reversedByNumber!) })]
    : entry.reversesId ? [entry.reversesId, t('web.gl.reverses', { number: ltr(entry.reversesNumber!) })] : null
  if (!other) return '—'
  return onOpen ? <button className="text-brand-800 underline" onClick={() => onOpen(other[0])}>{other[1]}</button> : <Badge tone={entry.reversedById ? 'warn' : 'info'}>{other[1]}</Badge>
}

export function EntryWindow({ admin, id, mayPost, onOpen, onClose, onReversed }: { admin: AdminApi; id: string; mayPost: boolean; onOpen: (id: string) => void; onClose: () => void; onReversed: (number: string) => void }) {
  const load = useLoad(useCallback(() => admin.journal(id), [admin, id]))
  const action = useAction()
  const entry = load.data?.entry

  async function reverse(of: JournalEntry) {
    const today = iraqToday()
    const values = await ask({
      title: t('web.gl.reverseOf', { number: ltr(of.number) }), text: t('web.gl.reverseText'), confirm: t('web.gl.reverse'), danger: true,
      fields: [
        { label: t('web.ask.reason'), required: true, multiline: true, maxLength: 300 },
        { label: t('web.gl.reverseDate'), type: 'date', required: true, initial: today, check: (day) => (day < of.date || day > today ? t('web.gl.reverseEarly') : null) },
      ],
    })
    if (!values) return
    const made = await action.run(() => admin.reverseJournal(of.id, values[1]!, values[0]!))
    if (made) onReversed(made.number)
  }

  return (
    <FormModal title={entry ? `${t('web.soon.sectionVoucher')} ${ltr(entry.number)}` : t('web.soon.sectionVoucher')} wide onClose={onClose}>
      {load.error && <LoadFailed message={load.error} onRetry={load.reload} />}
      {!load.data && !load.error && <Skeleton />}
      {load.data && entry && (
        <div className="space-y-5 text-sm">
          <Facts items={[
            [t('web.payments.date'), <bdi key="d" dir="ltr">{entry.date}</bdi>], [t('web.gl.kind'), entryKind(entry)],
            [t('web.gl.description'), entry.description], [t('web.gl.reference'), entry.reference],
            [t('web.acc.by'), <span key="b"><bdi dir="ltr">{entry.createdBy ?? '—'}</bdi> · {iraqTime().format(new Date(entry.createdAt))}</span>],
            [t('web.payments.status'), entry.reversedById || entry.reversesId ? <Links key="l" entry={entry} onOpen={onOpen} /> : null],
          ]} />
          <div className="table-scroll"><table className="w-full text-start" aria-label={t('web.soon.sectionLines')}>
            <thead><tr><th>{t('web.soon.account')}</th><th>{t('web.soon.debit')}</th><th>{t('web.soon.credit')}</th><th>{t('web.gl.original')}</th><th>{t('web.payments.note')}</th></tr></thead>
            <tbody>
              {load.data.lines.map((l) => (
                <tr key={l.lineNo}>
                  <td>{accountLabel({ code: l.accountCode, name: l.accountName, systemKey: l.accountSystemKey })}</td><td>{l.debit > 0 ? amount(l.debit) : ''}</td><td>{l.credit > 0 ? amount(l.credit) : ''}</td>
                  <td className="whitespace-nowrap">{l.currency === 'IQD' ? '—' : `${money(l.amount, l.currency)} × ${amount(l.rate)}`}</td><td>{l.note ?? '—'}</td>
                </tr>
              ))}
              <tr className="bg-brand-50 font-semibold"><td>{t('web.gl.total')}</td><td>{amount(entry.total)}</td><td>{amount(entry.total)}</td><td /><td /></tr>
            </tbody>
          </table></div>
          {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
          <PaperButton admin={admin} sheet={() => journalSheet(load.data!)} />{mayPost && entry.kind === 'manual' && !entry.reversedById && <button className="tool-button danger-button" disabled={action.busy} onClick={() => void reverse(entry)}>{t('web.gl.reverse')}</button>}
        </div>
      )}
    </FormModal>
  )
}

interface TypedLine { key: number; accountId: string; currency: string; debit: string; credit: string; note: string }
let lineKey = 0
const emptyLine = (): TypedLine => ({ key: ++lineKey, accountId: '', currency: 'IQD', debit: '', credit: '', note: '' })
const isEmpty = (l: TypedLine) => !l.accountId && !l.debit.trim() && !l.credit.trim() && !l.note.trim()
const clean = (text: string) => text.trim() || null

/** A voucher on its own page: it can be kept as a draft while it is not finished, and is posted only when debit and credit are equal. */
function VoucherForm({ admin, draft, onDone }: { admin: AdminApi; draft: JournalDraft | null; onDone: (message: string | null) => void }) {
  const today = iraqToday()
  const [id] = useState(() => draft?.id ?? crypto.randomUUID())
  const [version, setVersion] = useState<number | null>(draft?.version ?? null)
  const [head, setHead] = useState({ date: draft?.date ?? today, description: draft?.description ?? '', reference: draft?.reference ?? '' })
  const [lines, setLines] = useState<TypedLine[]>(() => draft
    ? draft.lines.map((l) => ({ key: ++lineKey, accountId: l.accountId, currency: l.currency, debit: l.debit > 0 ? String(l.debit) : '', credit: l.credit > 0 ? String(l.credit) : '', note: l.note ?? '' }))
    : [emptyLine(), emptyLine()])
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(false)
  const accounts = useLoad(useCallback(() => admin.glAccounts(), [admin]))
  const { date } = head
  const rateOfDay = useLoad(useCallback(async () => (date ? await admin.exchangeRateOn(date) : null), [admin, date]))
  const action = useAction()

  const touch = () => { setDirty(true); setSaved(false) }
  const change = (key: number, part: Partial<TypedLine>) => { touch(); setLines(lines.map((l) => (l.key === key ? { ...l, ...part } : l))) }
  const used = lines.filter((l) => !isEmpty(l))
  const values = used.map((l) => ({
    accountId: l.accountId, currency: l.currency, note: clean(l.note),
    debit: l.debit.trim() ? parseMoney(l.debit, l.currency).value : 0, credit: l.credit.trim() ? parseMoney(l.credit, l.currency).value : 0,
  }))
  const complete = values.length > 0 && values.every((v) => v.accountId && v.debit !== undefined && v.credit !== undefined && (v.debit > 0) !== (v.credit > 0))
  const numbers = values.map((v) => ({ accountId: v.accountId, currency: v.currency, note: v.note, debit: v.debit ?? 0, credit: v.credit ?? 0 }))
  const dollars = numbers.some((l) => l.currency !== 'IQD')
  // While the rate of another day is loading the old answer is still there: it is not used for the new day.
  const rate = rateOfDay.data?.date === date ? rateOfDay.data.rate : undefined
  const totals = dollars && rate === undefined ? null : voucherTotals(numbers, rate ?? null)
  const dateGood = date !== '' && date <= today

  async function save(): Promise<number | null> {
    if (!dirty && version !== null) return version
    const done = await admin.saveJournalDraft({ id, date, description: clean(head.description), reference: clean(head.reference), lines: numbers, version })
    setVersion(done.version)
    setDirty(false)
    return done.version
  }
  async function saveDraft(e: FormEvent) {
    e.preventDefault()
    if (complete && dateGood && await action.run(save)) setSaved(true)
  }
  async function post() {
    if (!await confirmAction({ title: t('web.gl.post'), text: t('web.gl.postText'), confirm: t('web.gl.post') })) return
    // The draft is saved first and then posted by its version: when the answer of the posting is lost, pressing the button again gives the same voucher and not a second one.
    const entry = await action.run(async () => admin.postJournalDraft(id, (await save())!))
    if (entry) onDone(t('web.gl.posted', { number: ltr(entry.number) }))
  }
  async function remove() {
    if (await confirmAction({ title: t('web.gl.deleteDraft'), confirm: t('web.gl.deleteDraft'), danger: true }) && await action.run(async () => (await admin.deleteJournalDraft(id), true))) onDone(null)
  }
  async function back() {
    if (!dirty || await confirmAction({ title: t('web.ask.leave'), confirm: t('web.ask.yes'), danger: true })) onDone(null)
  }

  return (
    <form className="space-y-6" onSubmit={(e) => void saveDraft(e)}>
      <PageHead title={t(draft ? 'web.gl.draft' : 'web.soon.newJournal')} note={t('web.soon.journalHint')}>
        <button type="button" className="tool-button" onClick={() => void back()}><ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />{t('web.ask.back')}</button>
      </PageHead>
      <Card title={t('web.soon.sectionVoucher')}>
        <div className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Field><input type="date" aria-label={t('web.payments.date')} required max={today} value={head.date} onChange={(e) => { touch(); setHead({ ...head, date: e.target.value }) }} /></Field>
          <Field><input aria-label={t('web.gl.reference')} maxLength={80} value={head.reference} onChange={(e) => { touch(); setHead({ ...head, reference: e.target.value }) }} /></Field>
          <div className="sm:col-span-2"><Field wide><input aria-label={t('web.gl.description')} maxLength={300} value={head.description} onChange={(e) => { touch(); setHead({ ...head, description: e.target.value }) }} /></Field></div>
        </div>
      </Card>
      <Card title={t('web.soon.sectionLines')} note={t('web.gl.controlHint')}>
        {accounts.error && <LoadFailed message={accounts.error} onRetry={accounts.reload} />}
        {!accounts.data && !accounts.error && <Skeleton rows={2} />}
        {accounts.data && (
          <ol className="space-y-3">
            {lines.map((l, i) => (
              <Line key={l.key} line={l} number={i + 1} accounts={accounts.data!} onChange={(part) => change(l.key, part)} onRemove={lines.length > 1 ? () => { touch(); setLines(lines.filter((x) => x.key !== l.key)) } : undefined} />
            ))}
          </ol>
        )}
        <button type="button" className="tool-button text-sm" disabled={lines.length >= 200} onClick={() => setLines([...lines, emptyLine()])}><Plus className="size-4" aria-hidden="true" />{t('web.gl.addLine')}</button>
      </Card>
      <Card title={t('web.gl.total')}>
        {rateOfDay.error && <LoadFailed message={rateOfDay.error} onRetry={rateOfDay.reload} />}
        <Facts items={[
          [t('web.soon.debitTotal'), totals ? money(totals.debit, 'IQD') : '—'], [t('web.soon.creditTotal'), totals ? money(totals.credit, 'IQD') : '—'], [t('web.soon.difference'), totals ? money(totals.difference, 'IQD') : '—'],
          [t('web.gl.rateUsed'), dollars && rate ? <bdi key="r" dir="ltr">1 USD = {amount(rate)} IQD</bdi> : null],
        ]} />
        {dollars && rate === null && <p role="alert" className="text-sm text-red-700">{t('web.gl.rateMissing')}</p>}
        {used.length > 0 && !complete && <p className="text-sm text-amber-800">{t('web.gl.lineProblem')}</p>}
        {complete && totals && <p role="status" className={`text-sm font-medium ${totals.balanced ? 'text-green-800' : 'text-amber-800'}`}>{t(totals.balanced ? 'web.gl.balanced' : 'web.error.journalNotBalanced')}</p>}
        {action.error && <p role="alert" className="text-sm text-red-700">{action.error}</p>}
        {action.code === 'APPROVAL_REQUIRED' && version !== null && !dirty && <SendForApproval key={version} admin={admin} request={() => ({ kind: 'journal_voucher', draftId: id, version })} />}
        {saved && <p role="status" className="text-sm text-green-800">{t('web.gl.draftSaved')}</p>}
        <div className="flex flex-wrap gap-2 text-sm">
          <button type="button" className="tool-button bg-brand-700" disabled={action.busy || !complete || !dateGood || !totals?.balanced} onClick={() => void post()}>{t('web.gl.post')}</button>
          <button className="tool-button" disabled={action.busy || !complete || !dateGood}>{t('web.gl.saveDraft')}</button>
          {version !== null && <button type="button" className="tool-button danger-button" disabled={action.busy} onClick={() => void remove()}>{t('web.gl.deleteDraft')}</button>}
        </div>
      </Card>
    </form>
  )
}

function Line({ line, number, accounts, onChange, onRemove }: { line: TypedLine; number: number; accounts: GlAccount[]; onChange: (part: Partial<TypedLine>) => void; onRemove?: () => void }) {
  const label = (key: TextKey) => t('web.gl.lineField', { field: t(key), number })
  const tree = accountTree(accounts)
  const chosen = accounts.find((a) => a.id === line.accountId)
  // Only the groups that have an account to choose; an account that was taken out of use after the draft was written still shows its name.
  const groups = tree.filter(({ account }) => account.isGroup).map(({ account }) => ({ account, own: tree.filter((x) => x.account.parentId === account.id && (takesVoucher(x.account) || x.account.id === line.accountId)) })).filter((g) => g.own.length > 0)
  const side = (name: 'debit' | 'credit', other: 'debit' | 'credit') => {
    const problem = line[name].trim() ? parseMoney(line[name], line.currency).problem : undefined
    return (
      <Field problem={problem && problem !== 'empty' ? t(moneyProblemKey(problem)) : null}>
        <input aria-label={label(`web.soon.${name}`)} inputMode="decimal" dir="ltr" value={line[name]} disabled={line[other].trim() !== ''} onChange={(e) => onChange({ [name]: e.target.value })} />
      </Field>
    )
  }
  return (
    <li className="grid grid-cols-2 items-start gap-3 border-b pb-3 text-sm lg:grid-cols-[minmax(0,2.4fr)_7.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto]">
      <div className="col-span-2 lg:col-span-1"><Field wide>
        <select className="w-full" aria-label={label('web.soon.account')} value={line.accountId} onChange={(e) => {
          const next = accounts.find((a) => a.id === e.target.value)
          onChange({ accountId: e.target.value, currency: next?.currency ?? line.currency })
        }}>
          <option value="">{t('web.gl.choose')}</option>
          {groups.map((g) => <optgroup key={g.account.id} label={accountLabel(g.account)}>{g.own.map(({ account }) => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}</optgroup>)}
        </select>
      </Field></div>
      <div className="col-span-2 lg:col-span-1"><Field>
        <select aria-label={label('web.daily.currency')} value={line.currency} disabled={!!chosen?.currency} onChange={(e) => onChange({ currency: e.target.value })}>{['IQD', 'USD'].map((c) => <option key={c}>{c}</option>)}</select>
      </Field></div>
      {side('debit', 'credit')}
      {side('credit', 'debit')}
      <div className="col-span-2 lg:col-span-1"><Field><input aria-label={label('web.payments.note')} maxLength={300} value={line.note} onChange={(e) => onChange({ note: e.target.value })} /></Field></div>
      {onRemove && <button type="button" className="icon-button lg:mt-6" aria-label={t('web.gl.removeLine', { number })} title={t('web.gl.removeLine', { number })} onClick={onRemove}><X className="size-4" aria-hidden="true" /></button>}
    </li>
  )
}
