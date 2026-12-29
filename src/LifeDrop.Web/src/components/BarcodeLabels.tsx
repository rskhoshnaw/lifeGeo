import { useRef, useState } from 'react'
import { Printer } from 'lucide-react'
import type { Product } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { barcodeSvg } from './barcode.ts'
import { Field } from './Field.tsx'
import { Modal } from './Modal.tsx'
import { printCopies } from './printDocument.ts'

const perPage = 24

/** Labels with a barcode for the chosen products, three in a row on A4 (plan step 5.172). A product without a barcode gets its code. The browser prints them. */
export function BarcodeLabels({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const sheet = useRef<HTMLDivElement>(null)
  const [copies, setCopies] = useState('1')
  const [price, setPrice] = useState(false)
  const count = Math.min(200, Math.max(1, Math.floor(Number(copies)) || 1))
  const labels = products.flatMap((p) => Array.from({ length: count }, () => p))
  const pages = Array.from({ length: Math.ceil(labels.length / perPage) }, (_, i) => labels.slice(i * perPage, (i + 1) * perPage))
  return (
    <Modal label={t('web.labels.title')} title={t('web.labels.title')} wide onClose={onClose}>
      <div className="space-y-4 p-5 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <Field><input aria-label={t('web.labels.copies')} type="number" min={1} max={200} className="w-28" value={copies} onChange={(e) => setCopies(e.target.value)} /></Field>
          <label className="flex items-center gap-2"><input type="checkbox" checked={price} onChange={(e) => setPrice(e.target.checked)} />{t('web.labels.price')}</label>
          <button type="button" className="tool-button bg-brand-700 ms-auto" onClick={() => sheet.current && printCopies(sheet.current)}><Printer className="size-4" aria-hidden="true" />{t('web.labels.print', { count: labels.length })}</button>
        </div>
        <div ref={sheet} className="table-scroll space-y-4">
          {pages.map((page, i) => (
            <article key={i} className="a4-sheet">
              <div className="grid grid-cols-3 gap-3">
                {page.map((p, n) => {
                  const code = p.barcode || p.code
                  const svg = barcodeSvg(code)
                  return (
                    <div key={n} className="barcode-label">
                      <div className="line-clamp-2 text-xs font-semibold">{p.name}</div>
                      {svg ? <div className="barcode-bars" dir="ltr" dangerouslySetInnerHTML={{ __html: svg }} /> : <p className="text-xs">{t('web.labels.noBarcode')}</p>}
                      <div className="text-xs"><bdi>{code}</bdi></div>
                      {price && <div className="text-sm font-bold"><bdi dir="ltr">{p.basePrice.toLocaleString('en-US', { maximumFractionDigits: 3 })} {p.currency}</bdi></div>}
                    </div>
                  )
                })}
              </div>
            </article>
          ))}
        </div>
      </div>
    </Modal>
  )
}
