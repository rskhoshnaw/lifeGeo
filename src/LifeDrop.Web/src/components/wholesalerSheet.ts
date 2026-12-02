import type { WholesalerOrder, WholesalerProduct } from '../api/admin.ts'
import { unitLabel } from '../pages/productView.ts'
import { csvCell } from './reportCsv.ts'

// Plan step 5.111: what the wholesaler officer sends to a wholesaler: the orders (no prices: the wholesaler has his own) and the list of medicines.
// Free and reliable: a file for Excel, a page to print or save as PDF, and a WhatsApp message (wa.me) with the text; no WhatsApp account of the company is needed.

// The number the way wa.me wants it: digits only, with the country code (Iraq, 964, when the number starts with 0).
export function whatsappNumber(phone: string | null | undefined): string | null {
  let digits = (phone ?? '').replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  else if (digits.startsWith('0')) digits = `964${digits.slice(1)}`
  return digits.length >= 8 ? digits : null
}

const unitText = (unit: string) => unitLabel(unit)

// One row per product line of every order.
export function ordersCsv(orders: WholesalerOrder[]): string {
  const head = ['order', 'date', 'customer', 'phone', 'address', 'place', 'product code', 'product', 'quantity', 'unit', 'note']
  const rows = orders.flatMap((o) =>
    o.lines.map((l) => [o.number, o.createdAt.slice(0, 10), o.customerName, [o.phone, o.phone2].filter(Boolean).join(' / '), o.address ?? '', o.place ?? '', l.productCode, l.productName, l.quantity, unitText(l.unit), o.note ?? '']),
  )
  return `﻿${[head, ...rows].map((r) => r.map((c) => csvCell(c as string | number)).join(',')).join('\n')}\n`
}

export function productsCsv(products: WholesalerProduct[]): string {
  const head = ['code', 'product', 'unit', 'scientific name', 'manufacturer']
  const rows = products.map((p) => [p.code, p.name, p.unit, p.scientificName ?? '', p.manufacturer ?? ''])
  return `﻿${[head, ...rows].map((r) => r.map((c) => csvCell(c)).join(',')).join('\n')}\n`
}

export function ordersText(title: string, orders: WholesalerOrder[]): string {
  const blocks = orders.map((o) => {
    const where = [o.place, o.address].filter(Boolean).join(' · ')
    const head = `${o.number} · ${o.createdAt.slice(0, 10)}\n${o.customerName}${where ? ` — ${where}` : ''}${o.phone ? ` — ${o.phone}` : ''}`
    return `${head}\n${o.lines.map((l) => `• ${l.productName} × ${l.quantity} ${unitText(l.unit)}`).join('\n')}${o.note ? `\n${o.note}` : ''}`
  })
  return [title, ...blocks].join('\n\n')
}

export function productsText(title: string, products: WholesalerProduct[]): string {
  return [title, ...products.map((p) => `• ${p.name} (${p.code}) ${p.unit}${p.manufacturer ? ` — ${p.manufacturer}` : ''}`)].join('\n')
}

// WhatsApp opens with the text ready. A long text does not fit in a link: then only the title and the line "the file is attached" go, and the file is attached by hand.
export const maxLinkText = 3000
export function whatsappLink(phone: string | null | undefined, text: string, title: string, attachedNote: string): { href: string; short: boolean } | null {
  const number = whatsappNumber(phone)
  if (!number) return null
  const short = text.length > maxLinkText
  return { href: `https://wa.me/${number}?text=${encodeURIComponent(short ? `${title}\n${attachedNote}` : text)}`, short }
}
