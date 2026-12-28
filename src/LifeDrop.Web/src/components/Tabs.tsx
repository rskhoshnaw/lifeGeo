import { useState, type KeyboardEvent, type ReactNode } from 'react'

export interface TabItem { id: string; label: string; count?: ReactNode }

/** The views of one page, as pills. Arrow keys move between them; the panel belongs to the tab by id (`<name>-panel-<id>`). */
export function Tabs({ name, label, items, value, onChange }: { name: string; label: string; items: TabItem[]; value: string; onChange: (id: string) => void }) {
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const forward = (e.key === 'ArrowRight') !== (getComputedStyle(e.currentTarget).direction === 'rtl')
    const next = items[(items.findIndex((x) => x.id === value) + (forward ? 1 : -1) + items.length) % items.length]!
    onChange(next.id)
    document.getElementById(`${name}-tab-${next.id}`)?.focus()
  }
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b" onKeyDown={onKey}>
      {items.map((x) => (
        <button key={x.id} type="button" role="tab" id={`${name}-tab-${x.id}`} aria-selected={x.id === value} aria-controls={`${name}-panel-${x.id}`} tabIndex={x.id === value ? 0 : -1} className="view-tab" onClick={() => onChange(x.id)}>
          {x.label}
          {x.count !== undefined && x.count !== null && <span className="rounded-full bg-slate-100 px-2 text-xs text-slate-700">{x.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function TabPanel({ name, id, active, className, children }: { name: string; id: string; active: boolean; className?: string; children: ReactNode }) {
  return <div role="tabpanel" id={`${name}-panel-${id}`} aria-labelledby={`${name}-tab-${id}`} hidden={!active} className={className}>{children}</div>
}

export interface View extends TabItem { content: () => ReactNode }

/** Tabs with their panels. A panel is made when its tab is opened for the first time and then stays, so what was typed in it is not lost by looking at another tab. One view has no tab bar. */
export function Views({ name, label, items, value, onChange }: { name: string; label: string; items: View[]; value?: string; onChange?: (id: string) => void }) {
  const [own, setOwn] = useState(items[0]?.id ?? '')
  const chosen = value ?? own
  const active = items.some((x) => x.id === chosen) ? chosen : (items[0]?.id ?? '')
  const [seen, setSeen] = useState<string[]>([active])
  if (!seen.includes(active)) setSeen([...seen, active])
  if (items.length === 1) return <>{items[0]!.content()}</>
  return (
    <>
      <Tabs name={name} label={label} items={items} value={active} onChange={onChange ?? setOwn} />
      {items.map((x) => <TabPanel key={x.id} name={name} id={x.id} active={x.id === active} className="space-y-6">{seen.includes(x.id) && x.content()}</TabPanel>)}
    </>
  )
}
