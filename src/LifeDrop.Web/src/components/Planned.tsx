import { Fragment, useId, type ReactNode } from 'react'
import { Construction, type LucideIcon } from 'lucide-react'
import { t } from '../i18n.ts'
import { Badge } from './Badge.tsx'
import { Field } from './Field.tsx'
import { word } from './figures.ts'
import { FormModal } from './Modal.tsx'

// The parts of a page whose server side is not built yet (plan step 5.144, docs/PLANNED-FEATURES.md section 2): the design is there, no number, row or working
// button is invented, and no request goes to a route that does not exist. When the server side comes, these parts are replaced by the real ones.
const whyId = 'planned-why'

export function SoonBadge() {
  return <Badge tone="warn">{t('web.planned.badge')}</Badge>
}

/** The top of a planned page: name, label, one sentence about the page, its buttons, and what does not work yet. */
export function SoonHead({ title, hint, missing, children }: { title: string; hint: string; missing: string; children?: ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3"><h2 className="text-2xl font-bold">{title}</h2><SoonBadge /></div>
          <p className="mt-1 text-sm text-slate-600">{hint}</p>
        </div>
        {children && <div className="no-print flex flex-wrap items-center gap-2 text-sm">{children}</div>}
      </div>
      <p id={whyId} role="note" className="no-print flex items-start gap-3 rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-800">
        <Construction className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{missing} {t('web.planned.why')}</span>
      </p>
    </>
  )
}

/** A button of the design that has no server side: off, and it says why. */
export function SoonButton({ label, icon: Icon }: { label: string; icon?: LucideIcon }) {
  return <button type="button" className="tool-button" disabled title={t('web.planned.why')} aria-describedby={whyId}>{Icon && <Icon className="size-4" aria-hidden="true" />}{label}</button>
}

/** A table. A missing value is a dash; without rows its one line says why it is empty. */
export function DataTable({ label, heads, rows, empty }: { label: string; heads: string[]; rows: ReactNode[][]; empty: string }) {
  return (
    <div className="table-scroll">
      <table className="w-full text-sm" aria-label={label}>
        <thead><tr>{heads.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell === null ? t('web.reports.noValue') : cell}</td>)}</tr>)}
          {rows.length === 0 && <tr><td colSpan={heads.length} className="py-10 text-center! font-normal! text-slate-600!">{empty}</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

/** The table of a part that cannot have rows yet. */
export function SoonTable({ label, heads }: { label: string; heads: string[] }) {
  return <DataTable label={label} heads={heads} rows={[]} empty={t('web.planned.empty')} />
}

export interface SoonField { name: string; type?: 'text' | 'number' | 'date' | 'select' | 'area' }

/** Fields that show the design only: everything is off, so nobody types something that would be lost. */
export function SoonFields({ fields }: { fields: SoonField[] }) {
  return (
    <fieldset disabled className="grid gap-4 sm:grid-cols-2">
      {fields.map(({ name, type = 'text' }) => (
        <Fragment key={name}>
          {type === 'select' ? <Field><select aria-label={word(name)}><option>{t('web.planned.choose')}</option></select></Field>
            : type === 'area' ? <Field wide><textarea aria-label={word(name)} rows={2} /></Field>
            : <Field><input aria-label={word(name)} type={type} /></Field>}
        </Fragment>
      ))}
    </fieldset>
  )
}

/** The design of a form in its pop-up window: the fields and lines, a save button that is off, and the reason. */
export function SoonForm({ title, fields, lines, onClose }: { title: string; fields: SoonField[]; lines?: string[]; onClose: () => void }) {
  const why = useId()
  return (
    <FormModal title={title} wide onClose={onClose}>
      <div className="space-y-5">
        <p id={why} role="note" className="rounded-md bg-amber-100 px-4 py-3 text-sm text-amber-800">{t('web.planned.form')}</p>
        <SoonFields fields={fields} />
        {lines && <SoonTable label={t('web.planned.lines')} heads={lines.map(word)} />}
        <div className="flex justify-end gap-2 text-sm">
          <button type="button" className="border px-4 py-2" onClick={onClose}>{t('web.dialog.close')}</button>
          <button type="button" className="bg-brand-700 px-4 py-2 text-white" disabled aria-describedby={why}>{t('web.stock.save')}</button>
        </div>
      </div>
    </FormModal>
  )
}

/** A card with a heading: one block of a page. */
export function Block({ title, hint, end, children }: { title: string; hint?: string; end?: ReactNode; children: ReactNode }) {
  return (
    <article className="panel min-w-0 p-5 lg:p-6" aria-label={title}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="text-lg font-semibold">{title}</h3>{hint && <p className="text-sm text-slate-600">{hint}</p>}</div>
        {end}
      </div>
      {children}
    </article>
  )
}
