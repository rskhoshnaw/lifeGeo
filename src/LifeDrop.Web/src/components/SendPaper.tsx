import { useState, type FormEvent } from 'react'
import { Send } from 'lucide-react'
import type { AdminApi, DocumentShare, SentChannel } from '../api/admin.ts'
import { t } from '../i18n.ts'
import type { DocSheet } from './documentData.ts'
import { Field } from './Field.tsx'
import { FormModal } from './Modal.tsx'
import { ltr } from './purchaseParts.tsx'
import { paperLink, toSent } from './papers.ts'
import { useAction } from './useLoad.ts'
import { whatsappDigits, whatsappUrl } from './whatsapp.ts'

const channels: SentChannel[] = ['whatsapp', 'email', 'link']

/** Sends one paper as a link that opens without signing in and stops working by itself (plan step 5.171). The message itself is sent by the person, in WhatsApp or the mail program. */
export function SendPaper({ admin, doc, company, disabled = false, onSent }: { admin: AdminApi; doc: DocSheet | undefined; company: string; disabled?: boolean; onSent?: () => void }) {
  const [open, setOpen] = useState(false)
  if (doc && !doc.source) return null
  return (
    <>
      <button type="button" className="tool-button" disabled={disabled || !doc} onClick={() => setOpen(true)}><Send className="size-4 rtl:-scale-x-100" aria-hidden="true" />{t('web.paper.send')}</button>
      {open && doc && <FormModal title={`${t('web.paper.send')} · ${doc.title} ${ltr(doc.number)}`} onClose={() => setOpen(false)}><SendForm admin={admin} doc={doc} company={company} onSent={onSent} /></FormModal>}
    </>
  )
}

function SendForm({ admin, doc, company, onSent }: { admin: AdminApi; doc: DocSheet; company: string; onSent?: () => void }) {
  const [channel, setChannel] = useState<SentChannel>('whatsapp')
  const [to, setTo] = useState({ whatsapp: doc.phone ?? '', email: '', link: '' })
  const [days, setDays] = useState('30')
  const [link, setLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const action = useAction()
  const problem = channel === 'whatsapp' && to.whatsapp.trim() && !whatsappDigits(to.whatsapp) ? t('web.paper.badPhone') : null
  const text = link ? t('web.paper.message', { company, title: doc.title, number: doc.number, link }) : ''
  const open = link && (channel === 'whatsapp' ? whatsappUrl(to.whatsapp, text) : channel === 'email' ? `mailto:${encodeURIComponent(to.email.trim())}?subject=${encodeURIComponent(`${company} · ${doc.title} ${doc.number}`)}&body=${encodeURIComponent(text)}` : null)
  async function submit(event: FormEvent) {
    event.preventDefault()
    const made = await action.run(() => admin.shareDocument({ id: crypto.randomUUID(), kind: doc.source!.kind, recordId: doc.source!.id, channel, sentTo: to[channel].trim() || null, days: Number(days), paper: toSent(doc) }))
    if (made) { setLink(paperLink(made.token)); onSent?.() }
  }
  if (link) return (
    <div className="space-y-4 text-sm">
      <p>{t('web.paper.linkReady', { days })}</p>
      <div className="flex items-center gap-2"><code dir="ltr" className="min-w-0 flex-1 break-all rounded bg-slate-100 px-2 py-1">{link}</code>
        <button type="button" className="tool-button" onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})}>{t(copied ? 'web.platform.copied' : 'web.platform.copy')}</button></div>
      {open && <a className="tool-button bg-brand-700" href={open} target="_blank" rel="noreferrer">{t(channel === 'whatsapp' ? 'web.paper.openWhatsApp' : 'web.paper.openEmail')}</a>}
      <p className="text-slate-600">{t('web.paper.onlyOnce')}</p>
    </div>
  )
  return (
    <form className="grid gap-4 text-sm sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <Field><select aria-label={t('web.paper.channel')} value={channel} onChange={(e) => setChannel(e.target.value as SentChannel)}>{channels.map((c) => <option key={c} value={c}>{t(`web.paper.channel.${c}`)}</option>)}</select></Field>
      <Field><select aria-label={t('web.paper.days')} value={days} onChange={(e) => setDays(e.target.value)}>{['7', '30', '90'].map((d) => <option key={d} value={d}>{t('web.paper.dayCount', { count: d })}</option>)}</select></Field>
      {channel === 'whatsapp' && <Field wide problem={problem}><input required type="tel" dir="ltr" aria-label={t('web.customers.phone')} maxLength={40} value={to.whatsapp} onChange={(e) => setTo({ ...to, whatsapp: e.target.value })} /></Field>}
      {channel === 'email' && <Field wide><input required type="email" dir="ltr" aria-label={t('web.paper.email')} maxLength={160} value={to.email} onChange={(e) => setTo({ ...to, email: e.target.value })} /></Field>}
      {channel === 'link' && <Field wide><input aria-label={t('web.paper.forWhom')} maxLength={160} value={to.link} onChange={(e) => setTo({ ...to, link: e.target.value })} /></Field>}
      <div className="space-y-3 sm:col-span-2">
        <p className="text-slate-600">{t('web.paper.sendHint')}</p>
        {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
        <button className="tool-button bg-brand-700" disabled={action.busy || !!problem}>{t('web.paper.makeLink')}</button>
      </div>
    </form>
  )
}

export function shareState(s: DocumentShare, now = Date.now()): 'closed' | 'expired' | 'open' {
  return s.revokedAt ? 'closed' : new Date(s.expiresAt).getTime() <= now ? 'expired' : 'open'
}
