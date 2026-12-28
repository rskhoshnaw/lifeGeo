import {
  ArrowLeftRight, Banknote, Boxes, Calculator, Coins, Building2, CalendarCheck, ChartColumn, ClipboardList, FlaskConical, House, Layers, ListChecks, Megaphone, Map, MapPinned, MessageSquareText, Package, Route, ScrollText, Settings, Undo2, WifiOff,
  ChartNoAxesCombined, ChartPie, FileText, Handshake, Landmark, Plug, ShieldCheck, SlidersHorizontal, TabletSmartphone,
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
// `planned`: the page exists but its server side is only partly built; the menu says so (docs/PLANNED-FEATURES.md, section 2).
// "account" is not in a group: it opens from the user menu.
export const placement: Record<string, { group: NavGroup | null; icon: LucideIcon; planned?: boolean }> = {
  home: { group: 'overview', icon: House },
  approvals: { group: 'overview', icon: ShieldCheck, planned: true },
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
  mobileField: { group: 'field', icon: TabletSmartphone, planned: true },
  warehouse: { group: 'stock', icon: Warehouse },
  warehouses: { group: 'stock', icon: Boxes },
  transfers: { group: 'stock', icon: ArrowLeftRight },
  purchasing: { group: 'stock', icon: Handshake, planned: true },
  payments: { group: 'accounting', icon: Banknote },
  cash: { group: 'accounting', icon: Coins },
  accounting: { group: 'accounting', icon: Calculator, planned: true },
  statements: { group: 'accounting', icon: Landmark, planned: true },
  documents: { group: 'accounting', icon: FileText, planned: true },
  reports: { group: 'insight', icon: ChartColumn },
  advancedReports: { group: 'insight', icon: ChartNoAxesCombined, planned: true },
  bi: { group: 'insight', icon: ChartPie, planned: true },
  users: { group: 'organisation', icon: Users },
  regions: { group: 'organisation', icon: Layers },
  places: { group: 'organisation', icon: MapPinned },
  targets: { group: 'organisation', icon: Target },
  devices: { group: 'organisation', icon: Smartphone },
  platform: { group: 'organisation', icon: Building2 },
  forms: { group: 'settings', icon: ClipboardList },
  wording: { group: 'settings', icon: SpellCheck },
  audit: { group: 'settings', icon: ScrollText },
  clientErrors: { group: 'settings', icon: WifiOff },
  feedback: { group: 'settings', icon: MessageSquareText },
  systemSettings: { group: 'settings', icon: SlidersHorizontal, planned: true },
  integrations: { group: 'settings', icon: Plug, planned: true },
  account: { group: null, icon: User },
}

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

const order = Object.keys(placement)

/** The groups that have at least one page this user may open, each with those pages in menu order. */
export function menuFor(items: NavItem[]) {
  const visible = items.filter((i) => i.visible).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  return groups.map((g) => ({ ...g, pages: visible.filter((i) => placement[i.id]?.group === g.id) })).filter((g) => g.pages.length > 0)
}

export function iconFor(id: string): LucideIcon {
  return placement[id]?.icon ?? House
}

/** The page is in the menu before its server side is complete. */
export function isPlanned(id: string): boolean {
  return placement[id]?.planned === true
}
