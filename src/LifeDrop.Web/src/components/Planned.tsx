import { useId, useState, type ReactNode } from 'react'
import { ArrowRight, Construction, Plus } from 'lucide-react'
import { t, type TextKey } from '../i18n.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import type { FieldDef, FormDef } from './plannedForms.ts'
import { TabPanel, Tabs, type TabItem } from './Tabs.tsx'

// The parts of a page that is designed before its server side exists (docs/PLANNED-FEATURES.md, section 2). The rules they carry: the label "under construction" is always
// seen, a number that is not known is "—", a table without data is empty, and a button that has nothing behind it is disabled and says why.

export function PlannedTag() {
  return <span className="planned-tag">{t('web.soon.tag')}</span>
}

/** The top of a planned page: its name with the label, the actions, and one plain sentence about what does not work yet. */
export function PlannedHead({ title, missing, children }: { title: string; missing: string; children?: ReactNode }) {
  return (
    <div className="no-print space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3"><h2 className="text-2xl font-bold">{title}</h2><PlannedTag /></div>
        {children && <div className="flex flex-wrap items-center gap-2 text-sm">{children}</div>}
      </div>
      <p role="note" className="flex items-start gap-2.5 rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-800"><Construction className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{missing}</p>
    </div>
  )
}

/** Buttons of the design that have no server side: disabled, with the reason in words beside them. */
export function NotYet({ labels, reason }: { labels: string[]; reason?: string }) {
  const id = useId()
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {labels.map((label) => <button key={label} type="button" disabled aria-describedby={id} className="tool-button">{label}</button>)}
      <span id={id} className="text-xs text-slate-600">{reason ?? t('web.soon.noServer')}</span>
    </div>
  )
}

/** Opens the design of a form. The form itself cannot be saved yet and says so. */
export function OpenForm({ form, onOpen, main = false }: { form: FormDef; onOpen: (form: FormDef) => void; main?: boolean }) {
  return <button type="button" className={`tool-button ${main ? 'bg-brand-700' : ''}`} onClick={() => onOpen(form)}><Plus className="size-4" aria-hidden="true" />{t(form.title)}</button>
}

export function Block({ title, hint, end, children }: { title: string; hint?: string; end?: ReactNode; children: ReactNode }) {
  return (
    <article className="panel min-w-0 space-y-4 p-5" aria-label={title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="text-lg font-semibold">{title}</h3>{hint && <p className="text-sm text-slate-600">{hint}</p>}</div>
        {end}
      </div>
      {children}
    </article>
  )
}

/** The table of the design with its headings and no rows. */
export function EmptyTable({ label, columns }: { label: string; columns: TextKey[] }) {
  return (
    <div className="table-scroll">
      <table className="w-full text-sm" aria-label={label}>
        <thead><tr>{columns.map((c) => <th key={c}>{t(c)}</th>)}</tr></thead>
        <tbody><tr><td colSpan={columns.length} className="text-slate-600">{t('web.soon.emptyTable')}</td></tr></tbody>
      </table>
    </div>
  )
}

/** Fixed lines (a statement, an ageing list) whose amounts are not known yet. */
export function DashTable({ label, columns, rows }: { label: string; columns: string[]; rows: { name: TextKey; kind?: 'head' | 'total' }[] }) {
  return (
    <div className="table-scroll">
      <table className="w-full text-sm" aria-label={label}>
        <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => r.kind === 'head'
            ? <tr key={r.name}><th scope="colgroup" colSpan={columns.length}>{t(r.name)}</th></tr>
            : <tr key={r.name} className={r.kind === 'total' ? 'bg-brand-50 font-semibold' : ''}><td>{t(r.name)}</td>{columns.slice(1).map((c) => <td key={c}>—</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  )
}

export interface Figure { label: string; value?: ReactNode; note?: ReactNode }
/** The numbers at the top; one without a value is not known yet and shows "—" with the reason. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
      {items.map((x) => (
        <div key={x.label} className="panel kpi-card">
          <dt className="text-sm text-slate-600">{x.label}</dt>
          <dd className="text-xl font-bold leading-tight sm:text-2xl">{x.value ?? '—'}</dd>
          <dd className="mt-auto text-xs text-slate-600">{x.value === undefined ? t('web.soon.noNumber') : x.note}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Tabs of which only the open one is drawn, so a hidden tab asks the server for nothing. */
export function TabbedView({ name, label, items, value, onChange, children }: { name: string; label: string; items: TabItem[]; value: string; onChange: (id: string) => void; children: ReactNode }) {
  return (
    <>
      <div className="no-print"><Tabs name={name} label={label} items={items} value={value} onChange={onChange} /></div>
      {items.map((x) => <TabPanel key={x.id} name={name} id={x.id} active={x.id === value} className="space-y-5">{x.id === value && children}</TabPanel>)}
    </>
  )
}

function DefField({ def }: { def: FieldDef }) {
  const label = t(def.label)
  if (def.kind === 'select') return <Field><select aria-label={label}><option>—</option></select></Field>
  if (def.kind === 'note') return <Field wide><textarea aria-label={label} rows={3} /></Field>
  return <Field><input aria-label={label} type={def.kind === 'date' ? 'date' : 'text'} inputMode={def.kind === 'money' ? 'decimal' : undefined} /></Field>
}

/** Filters or settings of the design, all disabled together. */
export function DeadFields({ fields, label }: { fields: FieldDef[]; label: string }) {
  return <fieldset disabled aria-label={label} className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">{fields.map((f) => <DefField key={f.label} def={f} />)}</fieldset>
}

// The owner's rule of 2026-12-28: a short form is a pop-up, a long one (more than one section) a page of its own with tabs. The fields are disabled, so nobody types into a form
// that cannot be saved.
export function PlannedForm({ form, onClose }: { form: FormDef; onClose: () => void }) {
  const [at, setAt] = useState('0')
  const section = form.sections[Number(at)]!
  const long = form.sections.length > 1
  const body = (
    <div className="space-y-5">
      <fieldset disabled className="min-w-0 space-y-5" aria-label={t(section.title)}>
        {section.fields.length > 0 && <div className="grid gap-4 sm:grid-cols-2">{section.fields.map((f) => <DefField key={f.label} def={f} />)}</div>}
        {section.lines && <EmptyTable label={t(section.title)} columns={section.lines} />}
        {section.lines && <button type="button" className="tool-button text-sm"><Plus className="size-4" aria-hidden="true" />{t('web.orders.addLine')}</button>}
        {section.totals && <dl className="tile grid gap-2 sm:grid-cols-3">{section.totals.map((k) => <div key={k}><dt className="text-xs text-slate-600">{t(k)}</dt><dd className="font-semibold">—</dd></div>)}</dl>}
      </fieldset>
      <div className="border-t pt-4"><NotYet labels={[t('web.places.save')]} reason={t('web.soon.noSave')} /></div>
    </div>
  )
  if (!long) return <FormModal title={t(form.title)} wide onClose={onClose}>{body}</FormModal>
  return (
    <section className="space-y-5 p-6">
      <button type="button" className="tool-button text-sm" onClick={onClose}><ArrowRight className="size-4 ltr:rotate-180" aria-hidden="true" />{t('web.c360.back')}</button>
      <PlannedHead title={t(form.title)} missing={t('web.soon.formHint')} />
      <TabbedView name="planned-form" label={t(form.title)} value={at} onChange={setAt} items={form.sections.map((s, i) => ({ id: String(i), label: t(s.title) }))}>
        <div className="panel p-5">{body}</div>
      </TabbedView>
    </section>
  )
}
