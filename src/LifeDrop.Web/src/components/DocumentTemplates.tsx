import { useCallback, useState, type FormEvent } from 'react'
import type { AdminApi, DocumentTemplate, PaperKind } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import type { DocSheet } from './documentData.ts'
import { DocumentSheet } from './DocumentSheet.tsx'
import { Field } from './Field.tsx'
import { letterheadOf, smallPicture } from './papers.ts'
import { Block } from './Planned.tsx'
import { LoadFailed, Skeleton } from './states.tsx'
import { useAction, useLoad } from './useLoad.ts'

type TemplateKind = 'all' | PaperKind
const flags = [['showLogo', 'web.paper.showLogo'], ['showQr', 'web.paper.showQr'], ['showSignatures', 'web.paper.showSignatures']] as const
const lines = [['legalName', 'web.soon.legalName', 160], ['phone', 'web.wholesaler.phone', 60], ['email', 'web.paper.email', 160], ['taxNumber', 'web.soon.taxNumber', 60]] as const

/** The head and foot of the papers: once for all of them, and what is different for one kind (plan step 5.171). */
export function DocumentTemplates({ admin, company, kinds, onSaved }: { admin: AdminApi; company: string; kinds: { id: PaperKind; label: string }[]; onSaved: () => void }) {
  const load = useLoad(useCallback(() => admin.documentTemplates(), [admin]))
  const [kind, setKind] = useState<TemplateKind>('all')
  if (load.error) return <LoadFailed message={load.error} onRetry={load.reload} />
  if (!load.data) return <Skeleton rows={5} />
  return (
    <Block title={t('web.paper.templates')} hint={t(load.data.mayChange ? 'web.paper.templatesHint' : 'web.paper.templatesRead')} end={
      <Field><select aria-label={t('web.paper.kind')} value={kind} onChange={(e) => setKind(e.target.value as TemplateKind)}><option value="all">{t('web.paper.allKinds')}</option>{kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>}>
      <TemplateForm key={`${kind} ${load.data.templates.length}`} admin={admin} company={company} kind={kind} label={kinds.find((k) => k.id === kind)?.label ?? t('web.statement.kind.invoice')} templates={load.data.templates} mayChange={load.data.mayChange} onSaved={() => { load.reload(); onSaved() }} />
    </Block>
  )
}

const blank = (kind: TemplateKind): DocumentTemplate => ({ kind, title: null, legalName: null, address: null, phone: null, email: null, taxNumber: null, footer: null, logo: null, showLogo: null, showQr: null, showSignatures: null })

function TemplateForm({ admin, company, kind, label, templates, mayChange, onSaved }: { admin: AdminApi; company: string; kind: TemplateKind; label: string; templates: DocumentTemplate[]; mayChange: boolean; onSaved: () => void }) {
  const [value, setValue] = useState(() => templates.find((x) => x.kind === kind) ?? blank(kind))
  const [saved, setSaved] = useState(false)
  const [badPicture, setBadPicture] = useState(false)
  const action = useAction(() => { setSaved(true); onSaved() })
  const all = templates.find((x) => x.kind === 'all')
  const set = (part: Partial<DocumentTemplate>) => { setValue({ ...value, ...part }); setSaved(false) }
  const same = (key: keyof DocumentTemplate) => (kind !== 'all' && all?.[key] ? String(all[key]) : undefined)   // what is taken from all papers when this stays empty
  const letter = letterheadOf([...templates.filter((x) => x.kind !== kind), value], kind)
  const sample: DocSheet = { title: label, number: '…', date: '…', party: '…', refs: [], columns: [t('web.orders.product'), t('web.orders.total')], rows: [['…', '…']], totals: [], note: null, signatures: [t('web.soon.preparedBy'), t('web.soon.receivedSign')] }
  async function pick(file: File | undefined) {
    if (!file) return
    setBadPicture(false)
    try { set({ logo: await smallPicture(file) }) } catch { setBadPicture(true) }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    void action.run(() => admin.setDocumentTemplate(value))
  }
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <form className="grid gap-4 text-sm sm:grid-cols-2" aria-label={t('web.soon.editTemplate')} onSubmit={submit}>
        <fieldset disabled={!mayChange} className="contents">
          {kind !== 'all' && <Field wide><input aria-label={t('web.paper.title')} maxLength={80} placeholder={label} value={value.title ?? ''} onChange={(e) => set({ title: e.target.value })} /></Field>}
          {lines.map(([key, text, max]) => <Field key={key}><input placeholder={same(key)} aria-label={t(text)} maxLength={max} type={key === 'email' ? 'email' : 'text'} dir={key === 'legalName' ? undefined : 'ltr'} value={value[key] ?? ''} onChange={(e) => set({ [key]: e.target.value })} /></Field>)}
          <Field wide><input placeholder={same('address')} aria-label={t('web.wholesaler.address')} maxLength={300} value={value.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></Field>
          <Field wide><textarea placeholder={same('footer')} aria-label={t('web.soon.footerText')} rows={2} maxLength={600} value={value.footer ?? ''} onChange={(e) => set({ footer: e.target.value })} /></Field>
          <div className="space-y-2 sm:col-span-2">
            <label className="block"><span className="mb-1 block text-slate-600">{t('web.paper.logo')}</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void pick(e.target.files?.[0])} /></label>
            {badPicture && <p role="alert" className="text-red-700">{t('web.paper.badPicture')}</p>}
            {value.logo && <div className="flex items-center gap-3"><img src={value.logo} alt={t('web.paper.logo')} className="h-12 w-auto rounded border bg-white object-contain" /><button type="button" className="tool-button" onClick={() => set({ logo: null })}>{t('web.paper.noLogo')}</button></div>}
          </div>
          {flags.map(([key, text]) => <Flag key={key} label={text} value={value[key]} general={kind === 'all' ? undefined : (all?.[key] ?? true)} onChange={(x) => set({ [key]: x })} />)}
          {mayChange && <div className="space-y-3 sm:col-span-2">
            {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
            {saved && !action.busy && <p role="status" className="text-emerald-800">{t('web.paper.saved')}</p>}
            <button className="tool-button bg-brand-700" disabled={action.busy}>{t('web.places.save')}</button>
          </div>}
        </fieldset>
      </form>
      <div className="min-w-0"><p className="mb-2 text-sm text-slate-600">{t('web.paper.preview')}</p><DocumentSheet doc={sample} company={company} letter={letter} check={letter.showQr === false ? null : window.location.origin} /></div>
    </div>
  )
}

function Flag({ label, value, general, onChange }: { label: TextKey; value: boolean | null; general?: boolean; onChange: (value: boolean | null) => void }) {
  if (general === undefined) return <label className="flex items-center gap-2"><input type="checkbox" checked={value ?? true} onChange={(e) => onChange(e.target.checked)} />{t(label)}</label>
  return (
    <Field><select aria-label={t(label)} value={value === null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value === 'true')}>
      <option value="">{t('web.paper.asAll', { value: t(general ? 'web.paper.shown' : 'web.paper.hidden') })}</option><option value="true">{t('web.paper.shown')}</option><option value="false">{t('web.paper.hidden')}</option>
    </select></Field>
  )
}
