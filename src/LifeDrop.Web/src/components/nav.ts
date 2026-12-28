import {
  BadgeCheck, BookOpenText, NotebookText, Brain, ListTree, ChartPie, FileText, Landmark, Plug, Scale, ShoppingBag, SlidersHorizontal, TabletSmartphone, ArrowLeftRight, Banknote, Boxes, Calculator, Coins, Building2, CalendarCheck, ChartColumn, ClipboardList, FlaskConical, House, Layers, ListChecks, Megaphone, Map, Network, MapPinned, MessageSquareText, Package, Route, ScrollText, Settings, Undo2, WifiOff,
  ShoppingCart, Smartphone, SpellCheck, Store, Target, TriangleAlert, Truck, Tv, User, Users, Warehouse, type LucideIcon,
} from 'lucide-react'
import type { TextKey } from '../i18n.ts'

export type NavGroup = 'overview' | 'sales' | 'customers' | 'field' | 'stock' | 'accounting' | 'insight' | 'organisation' | 'settings'

export interface NavItem {
  id: string
  label: string
  visible: boolean
}

// Where each screen lives in the menu (owner request 2026-12-28: what belongs together sits under one menu). The order inside a group is the order here.
// "account" is not in a group: it opens from the user menu.
export const placement: Record<string, { group: NavGroup | null; icon: LucideIcon }> = {
  home: { group: 'overview', icon: House },
  approvals: { group: 'overview', icon: BadgeCheck },
  alerts: { group: 'overview', icon: TriangleAlert },
  tv: { group: 'overview', icon: Tv },
  orders: { group: 'sales', icon: ShoppingCart },
  returns: { group: 'sales', icon: Undo2 },
  wholesaler: { group: 'sales', icon: Truck },
  catalog: { group: 'sales', icon: Package },
  customers: { group: 'customers', icon: Store },
  marketing: { group: 'customers', icon: Megaphone },
  map: { group: 'field', icon: Map },
  visits: { group: 'field', icon: CalendarCheck },
  route: { group: 'field', icon: Route },
  followups: { group: 'field', icon: ListChecks },
  samples: { group: 'field', icon: FlaskConical },
  mobileField: { group: 'field', icon: TabletSmartphone },
  warehouse: { group: 'stock', icon: Warehouse },
  warehouses: { group: 'stock', icon: Boxes },
  transfers: { group: 'stock', icon: ArrowLeftRight },
  purchasing: { group: 'stock', icon: ShoppingBag },
  accounting: { group: 'accounting', icon: Landmark },
  journals: { group: 'accounting', icon: BookOpenText },
  accounts: { group: 'accounting', icon: ListTree },
  ledger: { group: 'accounting', icon: NotebookText },
  payments: { group: 'accounting', icon: Banknote },
  cash: { group: 'accounting', icon: Coins },
  statements: { group: 'accounting', icon: Scale },
  documents: { group: 'accounting', icon: FileText },
  reports: { group: 'insight', icon: ChartColumn },
  advancedReports: { group: 'insight', icon: ChartPie },
  bi: { group: 'insight', icon: Brain },
  users: { group: 'organisation', icon: Users },
  regions: { group: 'organisation', icon: Layers },
  places: { group: 'organisation', icon: MapPinned },
  targets: { group: 'organisation', icon: Target },
  devices: { group: 'organisation', icon: Smartphone },
  platform: { group: 'organisation', icon: Building2 },
  systemSettings: { group: 'settings', icon: SlidersHorizontal },
  integrations: { group: 'settings', icon: Plug },
  systemOverview: { group: 'settings', icon: Network },
  forms: { group: 'settings', icon: ClipboardList },
  wording: { group: 'settings', icon: SpellCheck },
  audit: { group: 'settings', icon: ScrollText },
  clientErrors: { group: 'settings', icon: WifiOff },
  feedback: { group: 'settings', icon: MessageSquareText },
  account: { group: null, icon: User },
}

// Pages that are designed before their server side is complete (docs/PLANNED-FEATURES.md); the menu shows "under construction" beside their name.
export const planned: ReadonlySet<string> = new Set(['approvals', 'purchasing', 'accounting', 'statements', 'documents', 'advancedReports', 'bi', 'mobileField', 'systemSettings', 'integrations'])

export const groups: { id: NavGroup; label: TextKey; icon: LucideIcon }[] = [
  { id: 'overview', label: 'web.nav.overview', icon: House },
  { id: 'sales', label: 'web.nav.sales', icon: ShoppingCart },
  { id: 'customers', label: 'web.nav.customers', icon: Store },
  { id: 'field', label: 'web.nav.field', icon: Map },
  { id: 'stock', label: 'web.nav.stock', icon: Boxes },
  { id: 'accounting', label: 'web.nav.accounting', icon: Calculator },
  { id: 'insight', label: 'web.nav.insight', icon: ChartColumn },
  { id: 'organisation', label: 'web.nav.organisation', icon: Users },
  { id: 'settings', label: 'web.nav.settings', icon: Settings },
]

/** G and then this letter opens the page (design guide 6: G R = returns). The letter is the key of an English keyboard, so it is the same key in every keyboard language. */
export const pageKeys: Record<string, string> = {
  home: 'H', approvals: 'Q', alerts: 'A', orders: 'O', returns: 'R', catalog: 'K', customers: 'C', map: 'M', visits: 'V', route: 'G', followups: 'F',
  warehouses: 'W', transfers: 'T', payments: 'P', reports: 'E', users: 'U', places: 'L',
}

const order = Object.keys(placement)

/** The groups that have at least one page this user may open, each with those pages in menu order. */
export function menuFor(items: NavItem[]) {
  const visible = items.filter((i) => i.visible).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  return groups.map((g) => ({ ...g, pages: visible.filter((i) => placement[i.id]?.group === g.id) })).filter((g) => g.pages.length > 0)
}

export function iconFor(id: string): LucideIcon {
  return placement[id]?.icon ?? House
}
