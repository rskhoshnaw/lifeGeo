import { useCallback, useRef } from 'react'
import { Printer } from 'lucide-react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import type { DocSheet, Drawing } from './documentData.ts'
import { Modal } from './Modal.tsx'
import { printCopies } from './printDocument.ts'
import { Logo } from './Shell.tsx'
import { LoadFailed, Skeleton } from './states.tsx'
import { useLoad } from './useLoad.ts'

function DrawingView({ drawing: d }: { drawing: Drawing }) {
  return (
    <figure className="rounded-lg border p-3">
      <svg viewBox={`0 0 ${d.width} ${d.height}`} role="img" aria-label={d.label} className="mx-auto max-h-80 w-full">
        {d.lines.map((l, i) => <polyline key={i} points={l.points.map((p) => p.join(',')).join(' ')} fill="none" stroke={l.color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />)}
        {d.marks.map((m) => (
          <g key={m.text}>
            <circle cx={m.x} cy={m.y} r="10" fill="#b45309" stroke="#fff" strokeWidth="2" />
            <text x={m.x} y={m.y} dy="0.36em" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">{m.text}</text>
          </g>
        ))}
      </svg>
      <figcaption className="mt-2 text-xs text-slate-600">{d.label}</figcaption>
    </figure>
  )
}

// One A4 page. It stays white with dark ink in every theme, because it is paper.
export function DocumentSheet({ doc, company }: { doc: DocSheet; company: string }) {
  return (
    <div className="overflow-x-auto">
      <article className="a4-sheet" aria-label={`${doc.title} ${doc.number}`}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
          <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-md bg-hero text-hero-ink [--logo-dot:var(--color-hero)]"><Logo className="size-7" /></span><strong className="text-lg">{company}</strong></div>
          <div className="text-end"><h3 className="text-xl font-bold">{doc.title}</h3><div className="font-semibold"><bdi>{doc.number}</bdi></div><div className="text-sm"><bdi>{doc.date}</bdi></div></div>
        </div>
        {doc.warning && <p className="border px-3 py-2 text-sm font-semibold">{doc.warning}</p>}
        <dl className="grid gap-x-8 gap-y-3 rounded-lg bg-slate-50 p-4 text-sm sm:grid-cols-2">
          {([[doc.partyLabel ?? t('web.payments.customer'), doc.party], ...doc.refs] as [string, string][]).map(([label, value]) => <div key={label}><dt className="text-xs text-slate-600">{label}</dt><dd className="font-medium"><bdi>{value}</bdi></dd></div>)}
        </dl>
        {doc.drawing && <DrawingView drawing={doc.drawing} />}
        <div className="table-scroll"><table className="w-full text-sm">
          <thead><tr>{doc.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{doc.rows.map((row, i) => <tr key={i} className={doc.strong?.includes(i) ? 'font-bold' : ''}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
        </table></div>
        {doc.totals.length > 0 && <dl className="ms-auto w-full max-w-xs space-y-1.5 rounded-lg bg-slate-50 p-4 text-sm">{doc.totals.map(([label, value]) => <div key={label} className="flex justify-between gap-4 last:font-bold"><dt>{label}</dt><dd><bdi dir="ltr">{value}</bdi></dd></div>)}</dl>}
        {doc.note && <p className="text-sm">{t('web.payments.note')}: {doc.note}</p>}
        <footer className="mt-auto grid grid-cols-2 gap-10 pt-12 text-sm">{doc.signatures.map((s) => <div key={s} className="border-t pt-2">{s}</div>)}</footer>
      </article>
    </div>
  )
}

/** The papers of one or more records in a window, one page each: look first, then print or save as PDF. `load` must stay the same between renders. */
export function PrintDialog({ title, admin, company, load, onClose }: { title: string; admin: AdminApi; company: string; load: () => Promise<DocSheet[]>; onClose: () => void }) {
  const pages = useRef<HTMLDivElement>(null)
  const papers = useLoad(useCallback(async () => {
    const [docs, name] = await Promise.all([load(), admin.companyCard(company).then((c) => c.name, () => company)])
    return { docs, name }
  }, [load, admin, company]))
  return (
    <Modal label={title} title={title} wide onClose={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex justify-end">
          <button type="button" className="tool-button bg-brand-700" disabled={!papers.data} onClick={() => pages.current && printCopies(pages.current)}><Printer className="size-4" aria-hidden="true" />{t('web.wholesaler.print')}</button>
        </div>
        {papers.error ? <LoadFailed message={papers.error} onRetry={papers.reload} /> : !papers.data && <Skeleton rows={6} />}
        <div ref={pages} className="space-y-6">{papers.data?.docs.map((doc) => <DocumentSheet key={doc.number} doc={doc} company={papers.data!.name} />)}</div>
      </div>
    </Modal>
  )
}
