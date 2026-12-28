import { useEffect, useState, type ReactNode } from 'react'
import { Package, Plus, ShoppingCart, Store, type LucideIcon } from 'lucide-react'
import { t, type TextKey } from '../i18n.ts'
import { Modal } from './Modal.tsx'
import { iconFor, pageKeys, planned, type menuFor } from './nav.ts'
import { PlannedTag } from './Planned.tsx'
import { minSearch, type RecordHit, type RecordKind, type RecordResult, type RecordSearch } from './recordSearch.ts'

export interface QuickAction { id: string; label: string; run: () => void }
/** The search of customers, orders and products, and what opens a result. */
export interface RecordFinder { search: RecordSearch; open: (hit: RecordHit) => void }

const icons: Record<RecordKind, LucideIcon> = { customer: Store, order: ShoppingCart, product: Package }
const kinds: { kind: RecordKind; label: TextKey }[] = [
  { kind: 'customer', label: 'web.nav.customers' },
  { kind: 'order', label: 'web.search.orders' },
  { kind: 'product', label: 'web.tab.catalog' },
]
type Part = 'all' | 'pages' | 'records' | 'actions'
interface Option { id: string; keys?: string; icon: LucideIcon; label: ReactNode; note: string; planned?: boolean; run: () => void }

// Ctrl+K: go to a page, start something new, or open a customer, an order or a product. Only pages, actions and records this user may open are offered.
export function PageSearch({ menu, onChoose, onClose, actions = [], records }: { menu: ReturnType<typeof menuFor>; onChoose: (id: string) => void; onClose: () => void; actions?: QuickAction[]; records?: RecordFinder }) {
  const [text, setText] = useState('')
  const [index, setIndex] = useState(0)
  const [part, setPart] = useState<Part>('all')
  // The answer keeps the words it belongs to, so an older answer never stands under newer words.
  const [answer, setAnswer] = useState<{ text: string; result: RecordResult } | null>(null)
  const typed = text.trim()
  const wanted = typed.toLocaleLowerCase()
  const asks = records !== undefined && typed.length >= minSearch
  const search = records?.search

  useEffect(() => {
    if (!asks || !search) return
    let active = true
    const timer = setTimeout(() => void search(typed).then((result) => active && setAnswer({ text: typed, result })), 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [asks, search, typed])

  const result = asks && answer?.text === typed ? answer.result : null
  const matches = (...words: string[]) => words.join(' ').toLocaleLowerCase().includes(wanted)
  const all: { part: Part; label: string; options: Option[] }[] = [
    { part: 'pages', label: t('web.search.pages'), options: menu.flatMap((g) => g.pages.filter((p) => matches(p.label, t(g.label))).map((p) => ({ id: `page-${p.id}`, icon: iconFor(p.id), label: p.label, note: t(g.label), planned: planned.has(p.id), keys: pageKeys[p.id], run: () => onChoose(p.id) }))) },
    { part: 'actions', label: t('web.quick.title'), options: actions.filter((a) => matches(a.label, t('web.quick.title'))).map((a) => ({ id: `new-${a.id}`, icon: Plus, label: a.label, note: '', run: a.run })) },
    ...kinds.map(({ kind, label }) => ({
      part: 'records' as const,
      label: t(label),
      options: (result?.hits ?? []).filter((h) => h.kind === kind).map((h) => ({ id: `${kind}-${h.id}`, icon: icons[kind], label: <bdi>{h.title}</bdi>, note: h.detail, run: () => records?.open(h) })),
    })),
  ]
  const parts: [Part, TextKey][] = [['all', 'web.search.all'], ['pages', 'web.search.pages'], ...(records ? [['records', 'web.search.records'] as [Part, TextKey]] : []), ...(actions.length > 0 ? [['actions', 'web.quick.title'] as [Part, TextKey]] : [])]
  const sections = all.filter((s) => (part === 'all' || s.part === part) && s.options.length > 0)
  const found = sections.flatMap((s) => s.options)
  const looksInRecords = part === 'all' || part === 'records'
  const waiting = asks && looksInRecords && result === null
  const name = t(records ? 'web.search.label' : 'web.nav.search')
  const go = (option: Option) => {
    onClose()
    option.run()
  }

  return (
    <Modal label={name} onClose={onClose} className="mt-[12vh]">
      <div className="border-b p-3">
        <input
          type="search"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="page-search-list"
          aria-activedescendant={found[index]?.id}
          aria-label={name}
          placeholder={name}
          className="w-full"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (found.length > 0) setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length)
            } else if (e.key === 'Enter' && found[index]) {
              e.preventDefault()
              go(found[index])
            }
          }}
        />
      </div>
      {parts.length > 2 && (
        <div className="border-b px-3 py-2">
          <div className="segments text-sm" role="group" aria-label={t('web.search.parts')}>
            {parts.map(([id, label]) => <button key={id} type="button" aria-pressed={part === id} onClick={() => { setPart(id); setIndex(0) }}>{t(label)}</button>)}
          </div>
        </div>
      )}
      <ul id="page-search-list" role="listbox" aria-label={name} className="max-h-[55vh] overflow-y-auto p-2">
        {sections.map((s) => [
          ...(sections.length > 1 || records ? [<li key={s.label} role="presentation" className="px-3 pb-1 pt-3 text-xs font-semibold text-slate-600 first:pt-1">{s.label}</li>] : []),
          ...s.options.map((o) => {
            const i = found.indexOf(o)
            return (
              <li
                key={o.id}
                id={o.id}
                role="option"
                aria-selected={i === index}
                ref={(el) => { if (i === index) el?.scrollIntoView?.({ block: 'nearest' }) }}
                className={`flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 ${i === index ? 'bg-brand-50 text-brand-800' : ''}`}
                onMouseMove={() => setIndex(i)}
                onClick={() => go(o)}
              >
                <o.icon className="size-[1.1rem] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="min-w-0 truncate font-medium">{o.label}</span>
                {o.planned && <PlannedTag />}
                <span className="ms-auto max-w-[45%] truncate text-sm text-slate-600">{o.note}</span>
                {o.keys && <kbd className="shrink-0 whitespace-nowrap rounded-sm border bg-slate-50 px-1.5 font-sans text-xs text-slate-600 max-md:hidden" dir="ltr" title={t('web.search.keys', { key: o.keys })}>G {o.keys}</kbd>}
              </li>
            )
          }),
        ])}
      </ul>
      {waiting && <p role="status" className="px-4 pb-4 text-center text-sm text-slate-600">{t('web.search.searching')}</p>}
      {looksInRecords && result && result.failed.length > 0 && <p role="alert" className="px-4 pb-4 text-center text-sm text-red-700">{t('web.search.failed', { kinds: kinds.filter((k) => result.failed.includes(k.kind)).map((k) => t(k.label)).join('، ') })}</p>}
      {!waiting && found.length === 0 && !(looksInRecords && result?.failed.length) && !(part === 'records' && !asks) && <p role="status" className="px-4 pb-5 text-center text-sm text-slate-600">{t(records ? 'web.search.none' : 'web.nav.searchNone')}</p>}
      {records && looksInRecords && typed.length < minSearch && <p className="border-t px-4 py-2.5 text-xs text-slate-600">{t('web.search.hint', { count: minSearch })}</p>}
    </Modal>
  )
}
