import { MessageCircle } from 'lucide-react'
import { t } from '../i18n.ts'
import { whatsappUrl } from './whatsapp.ts'

// A small link that opens the WhatsApp chat with a person (a staff member or a customer). `compact`: only the picture, for the row of buttons of a card. Nothing shows when there is no usable number.
export function WhatsAppButton({ phone, who, compact = false }: { phone: string | null | undefined; who: string; compact?: boolean }) {
  const url = whatsappUrl(phone)
  if (!url) return null
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={t('web.whatsapp.to', { who })} title={t('web.whatsapp.to', { who })} className={compact ? 'card-action text-green-700' : 'ms-2 rounded border px-1.5 py-0.5 text-xs text-green-700'}>
      {compact ? <MessageCircle className="size-4" aria-hidden="true" /> : t('web.customers.whatsapp')}
    </a>
  )
}
