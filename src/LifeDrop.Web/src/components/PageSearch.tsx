import { useState } from 'react'
import { t } from '../i18n.ts'
import { Modal } from './Modal.tsx'
import { iconFor, isPlanned, type menuFor } from './nav.ts'
import { SoonMark } from './SoonMark.tsx'

// Jump to a page by typing part of its name or of its group (Ctrl+K). Only pages this user may open are listed; it does not search data.
export function PageSearch({ menu, onChoose, onClose }: { menu: ReturnType<typeof menuFor>; onChoose: (id: string) => void; onClose: () => void }) {
  const [text, setText] = useState('')
  const [index, setIndex] = useState(0)
  const wanted = text.trim().toLocaleLowerCase()
  const found = menu.flatMap((g) => g.pages.map((p) => ({ ...p, group: t(g.label) }))).filter((p) => `${p.label} ${p.group}`.toLocaleLowerCase().includes(wanted))
  const go = (id: string) => {
    onClose()
    onChoose(id)
  }

  return (
    <Modal label={t('web.nav.search')} onClose={onClose} className="mt-[12vh]">
      <div className="border-b p-3">
        <input
          type="search"
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="page-search-list"
          aria-activedescendant={found[index] ? `page-${found[index].id}` : undefined}
          aria-label={t('web.nav.search')}
          placeholder={t('web.nav.search')}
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
              go(found[index].id)
            }
          }}
        />
      </div>
      <ul id="page-search-list" role="listbox" aria-label={t('web.nav.search')} className="max-h-[50vh] overflow-y-auto p-2">
        {found.map((p, i) => {
          const Icon = iconFor(p.id)
          return (
            <li
              key={p.id}
              id={`page-${p.id}`}
              role="option"
              aria-selected={i === index}
              ref={(el) => { if (i === index) el?.scrollIntoView?.({ block: 'nearest' }) }}
              className={`flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5 ${i === index ? 'bg-brand-50 text-brand-800' : ''}`}
              onMouseMove={() => setIndex(i)}
              onClick={() => go(p.id)}
            >
              <Icon className="size-[1.1rem] shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="font-medium">{p.label}</span>
              {isPlanned(p.id) && <span><SoonMark /></span>}
              <span className="ms-auto text-sm text-slate-500">{p.group}</span>
            </li>
          )
        })}
      </ul>
      {found.length === 0 && <p role="status" className="px-4 pb-5 text-center text-sm text-slate-600">{t('web.nav.searchNone')}</p>}
    </Modal>
  )
}
