import type { AdminApi, DocumentTemplate, PaperKind, SentPaper } from '../api/admin.ts'
import type { DocSheet } from './documentData.ts'

// How the papers of the company look and what goes into their QR code (plan step 5.171). Without the server's answer a paper is still printed, plain and without a code.

export type Letterhead = Omit<DocumentTemplate, 'kind'>
export interface Dressed { doc: DocSheet; letter: Letterhead; check: string | null }

const empty: Letterhead = { title: null, legalName: null, address: null, phone: null, email: null, taxNumber: null, footer: null, logo: null, showLogo: null, showQr: null, showSignatures: null }

/** What is set for this kind of paper, and for everything it leaves empty what is set for all papers. */
export function letterheadOf(templates: DocumentTemplate[], kind: string | undefined): Letterhead {
  const [all, own] = [templates.find((x) => x.kind === 'all'), templates.find((x) => x.kind === kind)]
  const keys = Object.keys(empty) as (keyof Letterhead)[]
  return Object.fromEntries(keys.map((key) => [key, own?.[key] ?? (key === 'title' ? null : all?.[key]) ?? null])) as unknown as Letterhead
}

export const checkLink = (token: string) => `${window.location.origin}/#/check/${token}`
export const paperLink = (token: string) => `${window.location.origin}/#/paper/${token}`

/** The secret of a public page (#/check/… or #/paper/…), which opens without signing in. */
export function publicPage(hash: string): { page: 'check' | 'paper'; token: string } | null {
  const found = /^#\/(check|paper)\/([A-Za-z0-9_-]{44})$/.exec(hash)
  return found && { page: found[1] as 'check' | 'paper', token: found[2]! }
}

export async function dress(admin: AdminApi, docs: DocSheet[]): Promise<Dressed[]> {
  const templates = await admin.documentTemplates().then((x) => x.templates, () => [])
  const kinds = [...new Set(docs.flatMap((d) => (d.source && d.source.kind !== 'statement' && d.source.kind !== 'supplierStatement' ? [d.source.kind] : [])))]
  const tokens = new Map<string, string>()
  await Promise.all(kinds.filter((kind) => letterheadOf(templates, kind).showQr !== false).map(async (kind) => {
    const ids = docs.filter((d) => d.source?.kind === kind).map((d) => d.source!.id)
    for (const link of await admin.documentChecks(kind as Exclude<PaperKind, 'statement' | 'supplierStatement'>, ids).catch(() => [])) tokens.set(`${kind} ${link.recordId}`, link.token)
  }))
  return docs.map((doc) => {
    const token = doc.source && tokens.get(`${doc.source.kind} ${doc.source.id}`)
    return { doc, letter: letterheadOf(templates, doc.source?.kind), check: token ? checkLink(token) : null }
  })
}

const pairs = (rows: [string, string][]) => rows.map(([label, value]) => ({ label, value }))
/** The paper as it is sent: plain text, as it stands on the screen now. */
export const toSent = (doc: DocSheet): SentPaper => ({
  title: doc.title, number: doc.number, date: doc.date, warning: doc.warning ?? null, party: doc.party, partyLabel: doc.partyLabel ?? null, refs: pairs(doc.refs), columns: doc.columns, rows: doc.rows, strong: doc.strong ?? null, totals: pairs(doc.totals), note: doc.note, signatures: doc.signatures,
})
export const fromSent = (p: SentPaper): DocSheet => ({
  title: p.title, number: p.number, date: p.date, ...(p.warning ? { warning: p.warning } : {}), party: p.party, ...(p.partyLabel ? { partyLabel: p.partyLabel } : {}), refs: p.refs.map((x) => [x.label, x.value]), columns: p.columns, rows: p.rows, strong: p.strong ?? [], totals: p.totals.map((x) => [x.label, x.value]), note: p.note, signatures: p.signatures,
})

/** A picture made small enough for a paper, as a data address. */
export async function smallPicture(file: Blob, side = 480): Promise<string> {
  const image = await createImageBitmap(file)
  const scale = Math.min(1, side / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  const png = canvas.toDataURL('image/png')
  return png.length <= 270_000 ? png : side > 120 ? smallPicture(file, Math.round(side / 2)) : png
}
