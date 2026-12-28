import { useEffect, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { t } from '../i18n.ts'
import { Modal } from './Modal.tsx'
import { iconFor, isPlanned, type menuFor } from './nav.ts'
import { SoonMark } from './SoonMark.tsx'

/** One kind of record the search looks through. `find` gets at least two letters and gives the few best records. */
export interface SearchSource { id: string; label: string; icon: LucideIcon; find: (text: string) => Promise<SearchHit[]> }
export interface SearchHit { id: string; title: string; note?: string; open: () => void }
interface Results { text: string; hits: Record<string, SearchHit[]>; failed: string[] }
interface Row { id: string; icon: LucideIcon; title: string; note?: ReactNode; go: () => void }

const none: SearchSource[] = []

// Ctrl+K: jump to a page by part of its name or of its group and, with `sources`, to a customer, an order or a product. Only pages and records this user may open are listed.
export function PageSearch({ menu, sources = none, onChoose, onClose }: { menu: ReturnType<typeof menuFor>; sources?: SearchSource[]; onChoose: (id: string) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const [index, setIndex] = useState(0)
  const [results, setResults] = useState<Results | null>(null)
  const wanted = text.trim().toLocaleLowerCase()
  const asks = sources.length > 0 && wanted.length >= 2
  const current = asks && results?.text === wanted ? results : null

  // Asks the server a moment after the last letter; an answer to older letters is dropped.
  useEffect(() => {
    if (!asks) return
    let active = true
    const timer = setTimeout(() => {
      const failed: string[] = []
      void Promise.all(sources.map(async (s) => [s.id, await s.find(wanted).catch(() => (failed.push(s.label), []))] as const)).then((found) => {
        if (active) setResults({ text: wanted, hits: Object.fromEntries(found), failed })
      })
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [asks, sources, wanted])

  const pages: Row[] = menu.flatMap((g) => g.pages.map((p) => ({ ...p, group: t(g.label) }))).filter((p) => `${p.label} ${p.group}`.toLocaleLowerCase().includes(wanted))
    .map((p) => ({ id: p.id, icon: iconFor(p.id), title: p.label, note: <>{isPlanned(p.id) && <span className="me-3"><SoonMark /></span>}{p.group}</>, go: () => onChoose(p.id) }))
  const parts = [
    { id: 'pages', label: t('web.search.pages'), rows: pages },
    ...sources.map((s) => ({ id: s.id, label: s.label, rows: (current?.hits[s.id] ?? []).map((h) => ({ id: `${s.id}-${h.id}`, icon: s.icon, title: h.title, note: h.note, go: h.open })) })),
  ].filter((p) => p.rows.length > 0)
  const rows: Row[] = parts.flatMap((p) => p.rows)
  const go = (row: Row) => {
    onClose()
    row.go()
  }
  const label = t(sources.length > 0 ? 'web.search.everything' : 'web.nav.search')

  return (
    <Modal label={label} onClose={onClose} className="mt-[12vh]">
      <div className="border-b p-3">
        <input
          type="search"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="page-search-list"
          aria-activedescendant={rows[index] ? `page-${rows[index].id}` : undefined}
          aria-label={label}
          placeholder={label}
          className="w-full"
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              if (rows.length > 0) setIndex((index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
            } else if (e.key === 'Enter' && rows[index]) {
              e.preventDefault()
              go(rows[index])
            }
          }}
        />
      </div>
      <div id="page-search-list" role="listbox" aria-label={label} className="max-h-[50vh] overflow-y-auto p-2">
        {parts.map((part) => (
          <div key={part.id} role="group" aria-label={part.label}>
            {sources.length > 0 && <p aria-hidden="true" className="eyebrow px-3 pb-1 pt-2">{part.label}</p>}
            {part.rows.map((row) => {
              const i = rows.indexOf(row)
              return (
                <div
                  key={row.id}
                  id={`page-${row.id}`}
                  role="option"
                  aria-selected={i === index}
                  ref={(el) => { if (i === index) el?.scrollIntoView?.({ block: 'nearest' }) }}
                  className={`flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 ${i === index ? 'bg-brand-50 text-brand-800' : ''}`}
                  onMouseMove={() => setIndex(i)}
                  onClick={() => go(row)}
                >
                  <row.icon className="size-[1.1rem] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="min-w-0 truncate font-medium"><bdi>{row.title}</bdi></span>
                  <span className="ms-auto shrink-0 text-sm text-slate-500"><bdi>{row.note}</bdi></span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      {asks && !current && <p role="status" className="px-4 pb-4 text-center text-sm text-slate-600">{t('web.search.busy')}</p>}
      {(!asks || current) && rows.length === 0 && <p role="status" className="px-4 pb-5 text-center text-sm text-slate-600">{t(sources.length > 0 ? 'web.search.none' : 'web.nav.searchNone')}</p>}
      {current && current.failed.length > 0 && <p role="alert" className="border-t px-4 py-3 text-sm text-red-700">{t('web.search.failed', { names: current.failed.join(' · ') })}</p>}
    </Modal>
  )
}
