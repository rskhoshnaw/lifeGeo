import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Bell, ChevronDown, LogOut, Menu, Plus, Search, User, X } from 'lucide-react'
import { LanguagePicker } from './I18n.tsx'
import { ThemePicker } from './ThemePicker.tsx'
import { Credit } from './Credit.tsx'
import { PageSearch, type QuickAction, type RecordFinder } from './PageSearch.tsx'
import { ConnectionBanner, SyncedPill, type ConnectionSource } from './Connection.tsx'
import { t } from '../i18n.ts'
import { iconFor, menuFor, pageKeys, planned, type NavItem } from './nav.ts'
import { PlannedTag } from './Planned.tsx'

// The drop with a position dot: the one mark of the product (a delivery and a place).
export function Logo({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 2.2c3.7 4.3 6.2 7.3 6.2 10.6a6.2 6.2 0 0 1-12.4 0c0-3.3 2.5-6.3 6.2-10.6Z" fill="currentColor" />
      <circle cx="12" cy="13" r="2.5" fill="var(--logo-dot, var(--color-slate-50))" />
    </svg>
  )
}

// The frame of the signed-in panel (plan step 5.144, no side menu): a top bar with the page search, notifications and the user menu, under it the groups, and above the
// page the other pages of the same group. On phones the groups open as a sheet under the bar. The menus stay in the document and CSS hides them, so there is one
// button per page for both sizes. `kiosk` (an account that is only a TV screen): no menu, the page gets the whole width.
// On a phone the pages of a group are wider than the window; the open one is moved into view.
const showCurrent = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })

export function Shell({ items, current, onSelect, notifications, email, company, onSignOut, kiosk = false, quick = [], records, connection, onRetry = () => {}, children }: {
  items: NavItem[]
  current: string
  onSelect: (id: string) => void
  notifications: { id: string; label: string; count: number }
  email: string
  company: string
  onSignOut: () => void
  kiosk?: boolean
  /** What this user may start from the top bar ("Quick create"). */
  quick?: QuickAction[]
  records?: RecordFinder
  connection?: ConnectionSource
  onRetry?: () => void
  children: ReactNode
}) {
  // What is open: a group's list, the user menu ("user"), the phone sheet ("sheet") or nothing.
  const [open, setOpen] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const header = useRef<HTMLElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const menu = menuFor(items)
  const group = menu.find((g) => g.pages.some((p) => p.id === current))

  // Escape and a click outside close the open menu; Escape gives the focus back to the button that opened it.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(null)
      trigger.current?.focus()
    }
    const onDown = (e: PointerEvent) => !header.current?.contains(e.target as Node) && setOpen(null)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  // Ctrl+K / Cmd+K opens the page search.
  useEffect(() => {
    if (kiosk) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault()
        setOpen(null)
        setSearching(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [kiosk])

  const toggle = (id: string, button: HTMLElement) => {
    trigger.current = button
    setOpen(open === id ? null : id)
  }
  const choose = (id: string) => {
    onSelect(id)
    setOpen(null)
  }
  // G and then a letter opens a page. Not while somebody types, and not under an open window.
  const jump = useRef<(letter: string) => boolean>(() => false)
  useEffect(() => {
    jump.current = (letter) => {
      const page = menu.flatMap((g) => g.pages).find((p) => pageKeys[p.id] === letter)
      if (page) choose(page.id)
      return page !== undefined
    }
  })
  useEffect(() => {
    if (kiosk) return
    let since = 0
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.matches('input, select, textarea') || e.target.isContentEditable)
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing || document.querySelector('dialog[open]')) return void (since = 0)
      const letter = /^Key([A-Z])$/.exec(e.code)?.[1]
      if (since > 0 && e.timeStamp - since < 1500) {
        since = 0
        if (letter && jump.current(letter)) e.preventDefault()
      } else since = letter === 'G' ? e.timeStamp : 0
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [kiosk])
  const sheet = open === 'sheet'
  const searchLabel = t(records ? 'web.search.label' : 'web.nav.search')

  return (
    <div className={`flex min-h-screen flex-col ${kiosk ? '[--shell-h:4rem]' : '[--shell-h:8.25rem] lg:[--shell-h:11.25rem]'}`}>
      <header ref={header} className="sticky top-0 z-30 border-b bg-white">
        <div className="mx-auto flex h-16 max-w-[100rem] items-center gap-2 px-4 lg:gap-4 lg:px-6">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-md bg-hero text-hero-ink [--logo-dot:var(--color-hero)]">
              <Logo className="size-6" />
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900">LifeDrop</span>
          </div>
          {!kiosk && (
            <button className="icon-button ms-auto md:ms-4 md:flex md:w-64 md:justify-start xl:w-96 md:gap-2.5 md:border md:px-3" aria-label={searchLabel} onClick={() => { setOpen(null); setSearching(true) }}>
              <Search className="size-[1.1rem] shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden text-sm font-normal min-w-0 truncate text-slate-500 md:inline">{searchLabel}</span>
              <kbd className="ms-auto shrink-0 whitespace-nowrap hidden rounded-sm border bg-slate-50 px-1.5 font-sans text-xs text-slate-500 md:inline" dir="ltr">Ctrl K</kbd>
            </button>
          )}
          <div className={`flex items-center gap-1 ${kiosk ? 'ms-auto' : 'md:ms-auto'}`}>
            {!kiosk && quick.length > 0 && (
              <div className="relative">
                <button className="quick-button" aria-label={t('web.quick.title')} title={t('web.quick.title')} aria-expanded={open === 'quick'} onClick={(e) => toggle('quick', e.currentTarget)}>
                  <Plus className="size-5 shrink-0" strokeWidth={2} aria-hidden="true" />
                  <span className="max-lg:hidden">{t('web.quick.title')}</span>
                </button>
                {open === 'quick' && (
                  <ul className="popover absolute end-0 top-full z-10 mt-2 w-60 max-w-[calc(100vw-2rem)] p-2 max-sm:fixed max-sm:inset-x-4 max-sm:top-16 max-sm:w-auto">
                    {quick.map((q) => {
                      const Icon = iconFor(q.id)
                      return <li key={q.id}><button className="nav-item" onClick={() => { setOpen(null); q.run() }}><Icon className="size-[1.1rem] shrink-0" strokeWidth={1.75} aria-hidden="true" /><span>{q.label}</span></button></li>
                    })}
                  </ul>
                )}
              </div>
            )}
            {!kiosk && connection && <SyncedPill source={connection} className="hidden md:inline-flex" />}
            <button
              className={`icon-button ${current === notifications.id ? 'bg-brand-50 text-brand-800' : ''}`}
              aria-label={notifications.label}
              aria-current={current === notifications.id ? 'page' : undefined}
              onClick={() => choose(notifications.id)}
            >
              <Bell className="size-5" strokeWidth={1.75} aria-hidden="true" />
              {notifications.count > 0 && (
                <span aria-hidden="true" className="absolute end-0.5 top-0.5 grid min-w-4 place-items-center rounded-full bg-clay-600 px-1 text-[0.65rem] font-bold leading-4 text-white">
                  {notifications.count > 99 ? '99+' : notifications.count}
                </span>
              )}
            </button>
            <div className="relative">
              <button className="icon-button" aria-label={t('web.nav.user')} aria-expanded={open === 'user'} onClick={(e) => toggle('user', e.currentTarget)}>
                <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-brand-100 text-sm font-bold uppercase text-brand-800">{email.slice(0, 1)}</span>
              </button>
              <div className={`popover absolute end-0 top-full z-10 mt-2 w-72 max-w-[calc(100vw-2rem)] p-2 ${open === 'user' ? '' : 'hidden'}`}>
                <div className="border-b px-2.5 pb-2.5 pt-1.5">
                  <p className="truncate font-semibold" dir="auto">{email}</p>
                  <p className="truncate text-sm text-slate-500">{company}</p>
                  {!kiosk && connection && <SyncedPill source={connection} className="mt-2 inline-flex md:hidden" />}
                </div>
                <div className="space-y-2 border-b px-2.5 py-3 text-sm">
                  <div className="flex items-center justify-between gap-3"><span aria-hidden="true">{t('web.language')}</span><LanguagePicker /></div>
                  <div className="flex items-center justify-between gap-3"><span aria-hidden="true">{t('web.theme')}</span><ThemePicker /></div>
                </div>
                <div className="pt-2">
                  {items.filter((i) => i.id === 'account' && i.visible).map((i) => (
                    <button key={i.id} className="nav-item" aria-current={current === i.id ? 'page' : undefined} onClick={() => choose(i.id)}>
                      <User className="size-[1.1rem]" strokeWidth={1.75} aria-hidden="true" />
                      <span>{i.label}</span>
                    </button>
                  ))}
                  <button className="nav-item" onClick={onSignOut}>
                    <LogOut className="size-[1.1rem] rtl:-scale-x-100" strokeWidth={1.75} aria-hidden="true" />
                    <span>{t('web.signOut')}</span>
                  </button>
                </div>
              </div>
            </div>
            {!kiosk && (
              <button className="icon-button lg:hidden" aria-label={t(sheet ? 'web.nav.close' : 'web.nav.open')} aria-expanded={sheet} onClick={(e) => toggle('sheet', e.currentTarget)}>
                {sheet ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>

        {!kiosk && (
          <nav
            aria-label="LifeDrop"
            className={`border-t max-lg:absolute max-lg:inset-x-0 max-lg:top-full max-lg:max-h-[calc(100dvh-4rem)] max-lg:overflow-y-auto max-lg:border-b max-lg:bg-white max-lg:shadow-xl ${sheet ? '' : 'max-lg:hidden'}`}
          >
            <ul className="mx-auto max-w-[100rem] gap-1 max-lg:grid max-lg:gap-5 max-lg:p-4 max-lg:sm:grid-cols-2 lg:flex lg:h-12 lg:items-center lg:justify-between lg:px-6 xl:justify-start">
              {menu.map((g) => {
                const single = g.pages.length === 1
                const active = g === group
                const Icon = single ? iconFor(g.pages[0]!.id) : g.icon
                if (single) {
                  const page = g.pages[0]!
                  return (
                    <li key={g.id}>
                      <button className="nav-group max-lg:w-full" data-active={active} aria-current={active ? 'page' : undefined} onClick={() => choose(page.id)}>
                        <Icon className="size-[1.05rem] lg:max-xl:hidden" strokeWidth={1.75} aria-hidden="true" />
                        {page.label}
                        {planned.has(page.id) && <PlannedTag />}
                      </button>
                    </li>
                  )
                }
                return (
                  <li key={g.id} className="relative">
                    <p className="eyebrow mb-1 px-2.5 lg:hidden">{t(g.label)}</p>
                    <button
                      className="nav-group max-lg:hidden"
                      data-active={active}
                      aria-label={g.id === 'overview' ? undefined : t('web.nav.menuOf', { name: t(g.label) })}
                      aria-expanded={g.id === 'overview' ? undefined : open === g.id}
                      onClick={(e) => (g.id === 'overview' ? choose(g.pages[0]!.id) : toggle(g.id, e.currentTarget))}
                    >
                      <Icon className="size-[1.05rem] lg:max-xl:hidden" strokeWidth={1.75} aria-hidden="true" />
                      {t(g.label)}
                      {g.id !== 'overview' && <ChevronDown className={`size-3.5 transition-transform ${open === g.id ? 'rotate-180' : ''}`} aria-hidden="true" />}
                    </button>
                    <ul className={`max-lg:grid max-lg:grid-cols-2 max-lg:gap-1 lg:absolute lg:start-0 lg:top-full lg:mt-1.5 lg:min-w-56 lg:p-2 lg:rounded-lg lg:border lg:bg-white lg:shadow-xl ${open === g.id ? '' : 'lg:hidden'}`}>
                      {g.pages.map((i) => {
                        const PageIcon = iconFor(i.id)
                        return (
                          <li key={i.id} className="min-w-0">
                            <button className="nav-item" aria-current={i.id === current ? 'page' : undefined} onClick={() => choose(i.id)}>
                              <PageIcon className="size-[1.1rem] shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              <span className="min-w-0 truncate">{i.label}</span>
                              {planned.has(i.id) && <PlannedTag />}
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </li>
                )
              })}
            </ul>
          </nav>
        )}
      </header>

      {!kiosk && connection && <ConnectionBanner source={connection} onRetry={onRetry} />}
      {!kiosk && group && group.pages.length > 1 && (
        <nav aria-label={t(group.label)} className="mx-auto w-full max-w-[100rem] overflow-x-auto px-4 pt-4 lg:px-6">
          <ul className="flex w-max gap-1 rounded-full border bg-white p-1">
            {group.pages.map((i) => (
              <li key={i.id}>
                <a
                  ref={i.id === current ? showCurrent : undefined}
                  href={`#${i.id}`}
                  className="page-tab"
                  aria-current={i.id === current ? 'page' : undefined}
                  onClick={(e) => {
                    e.preventDefault()
                    choose(i.id)
                  }}
                >
                  {i.label}
                  {planned.has(i.id) && <PlannedTag />}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <main className={`w-full min-w-0 flex-1 ${kiosk ? '' : 'mx-auto max-w-[100rem]'}`}>{children}</main>
      {!kiosk && <footer className="mt-8 border-t px-6 py-4 text-center"><Credit /></footer>}
      {searching && <PageSearch menu={menu} onChoose={choose} onClose={() => setSearching(false)} actions={quick} records={records} />}
    </div>
  )
}
