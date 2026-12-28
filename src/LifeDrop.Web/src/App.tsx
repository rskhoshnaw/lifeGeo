import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Account, ApiClient, CompanyProfile } from './api/client.ts'
import { AdminApi, can, errorMessage, Permissions, type Me } from './api/admin.ts'
import { LoginPage } from './pages/LoginPage.tsx'
import { SuspendedPage } from './pages/SuspendedPage.tsx'
import { WordingPage } from './pages/WordingPage.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { UsersPage } from './pages/UsersPage.tsx'
import { AccountPage } from './pages/AccountPage.tsx'
import { DevicesPage } from './pages/DevicesPage.tsx'
import { CustomersPage } from './pages/CustomersPage.tsx'
import { VisitsPage } from './pages/VisitsPage.tsx'
import { RegionsPage } from './pages/RegionsPage.tsx'
import { LiveMapPage } from './pages/LiveMapPage.tsx'
import { AuditPage } from './pages/AuditPage.tsx'
import { ClientErrorsPage } from './pages/ClientErrorsPage.tsx'
import { CatalogPage } from './pages/CatalogPage.tsx'
import { OrdersPage, WarehousesPage } from './pages/OrdersPage.tsx'
import { ReportsPage } from './pages/ReportsPage.tsx'
import { FormsPage } from './pages/FormsPage.tsx'
import { isTvOnly, TvPage } from './pages/TvPage.tsx'
import { ReturnsPage } from './pages/ReturnsPage.tsx'
import { TransfersPage } from './pages/TransfersPage.tsx'
import { CustomerFilePage, customerFileHash, customerIdFromHash } from './pages/CustomerFilePage.tsx'
import { PlatformPage } from './pages/PlatformPage.tsx'
import { RouteHistoryPage } from './pages/RouteHistoryPage.tsx'
import { AlertsPage } from './pages/AlertsPage.tsx'
import { FollowUpsPage } from './pages/FollowUpsPage.tsx'
import { SamplesPage } from './pages/SamplesPage.tsx'
import { TargetsPage } from './pages/TargetsPage.tsx'
import { DailyCash } from './components/DailyCash.tsx'
import { PaymentsPage } from './pages/PaymentsPage.tsx'
import { WarehousePage } from './pages/WarehousePage.tsx'
import { WholesalerPage } from './pages/WholesalerPage.tsx'
import { MarketingPage } from './pages/MarketingPage.tsx'
import { PlacesPage } from './pages/PlacesPage.tsx'
import { NotificationsPage } from './pages/NotificationsPage.tsx'
import { FeedbackPage } from './pages/FeedbackPage.tsx'
import { ApprovalsPage } from './pages/ApprovalsPage.tsx'
import { MobileFieldPage } from './pages/MobileFieldPage.tsx'
import { PurchasingPage } from './pages/PurchasingPage.tsx'
import { AccountingPage } from './pages/AccountingPage.tsx'
import { StatementsPage } from './pages/StatementsPage.tsx'
import { DocumentsPage } from './pages/DocumentsPage.tsx'
import { AdvancedReportsPage } from './pages/AdvancedReportsPage.tsx'
import { BiPage } from './pages/BiPage.tsx'
import { SystemSettingsPage } from './pages/SystemSettingsPage.tsx'
import { IntegrationsPage } from './pages/IntegrationsPage.tsx'
import { I18nProvider } from './components/I18n.tsx'
import { Shell } from './components/Shell.tsx'
import { Connection } from './components/Connection.tsx'
import { Forbidden } from './components/States.tsx'
import { searchSources } from './components/searchSources.ts'
import type { PageStart } from './components/pageStart.ts'
import { setCurrentProfile, setTextOverrides, t, useLang } from './i18n.ts'

type Tab = 'home' | 'map' | 'visits' | 'users' | 'devices' | 'customers' | 'places' | 'catalog' | 'orders' | 'warehouses' | 'payments' | 'cash' | 'returns' | 'transfers' | 'samples' | 'followups' | 'alerts' | 'route' | 'reports' | 'targets' | 'warehouse' | 'wholesaler' | 'marketing' | 'regions' | 'audit' | 'clientErrors' | 'forms' | 'wording' | 'platform' | 'tv' | 'notifications' | 'feedback' | 'approvals' | 'mobileField' | 'purchasing' | 'accounting' | 'statements' | 'documents' | 'advancedReports' | 'bi' | 'systemSettings' | 'integrations' | 'account'

export default function App({ api }: { api: ApiClient }) {
  return (
    <I18nProvider>
      <Root api={api} />
    </I18nProvider>
  )
}

function Root({ api }: { api: ApiClient }) {
  useLang() // re-render everything when the language changes
  const [account, setAccount] = useState<Account | null>(() => api.account)

  useEffect(() => api.onSignedOut(() => setAccount(null)), [api])

  const [suspended, setSuspended] = useState(false)
  useEffect(() => api.onSuspended(setSuspended), [api])

  if (!account) return <LoginPage api={api} onSignedIn={setAccount} />
  if (suspended) return <SuspendedPage onRetry={() => void api.retrySuspended()} onSignOut={() => void api.logout()} />
  return <SignedIn api={api} account={account} />
}

function SignedIn({ api, account }: { api: ApiClient; account: Account }) {
  const admin = useMemo(() => new AdminApi(api), [api])
  const [me, setMe] = useState<Me | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTabState] = useState<Tab>('home')
  // A customer's file lives in the address (#/customer/<id>) so it can open in its own tab; choosing a menu item leaves it.
  const [fileOf, setFileOf] = useState<string | null>(() => customerIdFromHash(window.location.hash))
  useEffect(() => {
    const onHash = () => setFileOf(customerIdFromHash(window.location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  // What the top bar asked the page to open with (a new record or one that was found); `n` makes the same page start again.
  const [start, setStart] = useState<PageStart & { n: number }>({ n: 0 })
  const setTab = useCallback((next: Tab, how: PageStart = {}) => {
    if (customerIdFromHash(window.location.hash)) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setFileOf(null)
    setTabState(next)
    setStart((last) => ({ ...how, n: last.n + 1 }))
  }, [])
  const [unread, setUnread] = useState(0)
  const [alertCount, setAlertCount] = useState(0)
  const [, setWording] = useState('')
  const [company, setCompany] = useState<CompanyProfile | null>(null)
  const [hiddenModules, setHiddenModules] = useState<string[]>([])

  // The company's profile (plan steps 4.3 and 4.48): a food distributor says shops and restaurants, a company may use its own wording and may switch parts of the product off.
  useEffect(() => {
    void api.companyProfile(account.tenantCode).then((profile) => {
      setCurrentProfile(profile.industry === 'food' ? 'food' : '')
      setTextOverrides(profile.texts)
      setHiddenModules(profile.hiddenModules)
      setCompany(profile)
      setWording(profile.industry + JSON.stringify(profile.texts))
    })
  }, [api, account.tenantCode])

  // The unread count next to the Notifications tab: read when the page opens and again every minute. A failure is ignored (the tab
  // still works, the number just stays).
  const refreshUnread = useCallback(() => {
    admin.unreadCount().then(setUnread, () => {})
  }, [admin])
  // The number of new alerts next to the Alerts tab, for users who may read alerts.
  const canAlerts = can(me, ...Permissions.alerts)
  const refreshAlerts = useCallback(() => {
    if (canAlerts) admin.alertCount().then(setAlertCount, () => {})
  }, [admin, canAlerts])
  useEffect(() => {
    refreshAlerts()
    const timer = setInterval(refreshAlerts, 60_000)
    return () => clearInterval(timer)
  }, [refreshAlerts])
  useEffect(() => {
    refreshUnread()
    const timer = setInterval(refreshUnread, 60_000)
    return () => clearInterval(timer)
  }, [refreshUnread])

  useEffect(() => {
    admin.me().then((m) => {
      setMe(m)
      if (isTvOnly(m)) setTab('tv')   // a screen account opens on the wall screen
    }, (e: unknown) => setError(errorMessage(e)))
  }, [admin, setTab])

  // Tabs follow the user's permissions and the parts the company switched off; hiding is for convenience only, the server checks every request.
  const shows = (module: string) => !hiddenModules.includes(module)
  const tabs: { id: Tab; label: string; visible: boolean }[] = [
    { id: 'home', label: t('web.tab.home'), visible: true },
    { id: 'map', label: t('web.tab.map'), visible: can(me, ...Permissions.liveMap) },
    { id: 'visits', label: t('web.tab.visits'), visible: can(me, ...Permissions.planVisits) },
    { id: 'users', label: t('web.tab.users'), visible: can(me, ...Permissions.users) },
    { id: 'devices', label: t('web.tab.devices'), visible: can(me, ...Permissions.devices) },
    { id: 'customers', label: t('web.tab.customers'), visible: can(me, ...Permissions.customers, ...Permissions.approveCustomers) },
    { id: 'places', label: t('web.tab.places'), visible: can(me, ...Permissions.places) },
    { id: 'catalog', label: t('web.tab.catalog'), visible: shows('catalog') && can(me, ...Permissions.catalog) },
    { id: 'orders', label: t('web.tab.orders'), visible: shows('orders') && can(me, ...Permissions.orders) },
    { id: 'warehouses', label: t('web.tab.warehouses'), visible: shows('orders') && can(me, ...Permissions.manageWarehouses, ...Permissions.reports) },
    { id: 'payments', label: t('web.tab.payments'), visible: shows('payments') && can(me, ...Permissions.payments) },
    { id: 'cash', label: t('web.tab.cash'), visible: shows('orders') && can(me, ...Permissions.reports) },
    { id: 'returns', label: t('web.tab.returns'), visible: shows('orders') && can(me, ...Permissions.returns) },
    { id: 'transfers', label: t('web.tab.transfers'), visible: shows('orders') && can(me, ...Permissions.manageWarehouses, ...Permissions.warehouseWork) },
    { id: 'samples', label: t('web.tab.samples'), visible: shows('samples') && can(me, ...Permissions.samples) },
    { id: 'followups', label: t('web.tab.followups'), visible: shows('followups') && can(me, ...Permissions.followUps) },
    { id: 'alerts', label: alertCount > 0 ? `${t('web.tab.alerts')} (${alertCount})` : t('web.tab.alerts'), visible: canAlerts },
    { id: 'route', label: t('web.tab.route'), visible: can(me, ...Permissions.routeHistory) },
    { id: 'reports', label: t('web.tab.reports'), visible: can(me, ...Permissions.reports) },
    { id: 'feedback', label: t('web.tab.feedback'), visible: can(me, ...Permissions.feedback) },
    { id: 'targets', label: t('web.tab.targets'), visible: can(me, ...Permissions.targets) },
    { id: 'warehouse', label: t('web.tab.warehouse'), visible: shows('warehouse') && can(me, ...Permissions.warehouseWork) },
    { id: 'wholesaler', label: t('web.tab.wholesaler'), visible: shows('warehouse') && can(me, ...Permissions.wholesalerWork) },
    { id: 'marketing', label: t('web.tab.marketing'), visible: can(me, ...Permissions.marketing) },
    { id: 'regions', label: t('web.tab.regions'), visible: can(me, ...Permissions.regions) },
    { id: 'audit', label: t('web.tab.audit'), visible: can(me, ...Permissions.audit) },
    { id: 'clientErrors', label: t('web.tab.clientErrors'), visible: can(me, ...Permissions.clientErrors) },
    { id: 'tv', label: t('web.tab.tv'), visible: can(me, ...Permissions.reports, ...Permissions.liveMap) },
    { id: 'forms', label: t('web.tab.forms'), visible: can(me, ...Permissions.forms) },
    { id: 'wording', label: t('web.tab.wording'), visible: can(me, ...Permissions.assignRoles) },
    { id: 'platform', label: t('web.tab.platform'), visible: can(me, ...Permissions.platform) },
    // Pages whose server side is only partly built (docs/PLANNED-FEATURES.md): each uses the nearest existing permission.
    { id: 'approvals', label: t('web.tab.approvals'), visible: can(me, ...Permissions.approveCustomers, ...Permissions.approveReturns, ...Permissions.managePayments) },
    { id: 'mobileField', label: t('web.tab.mobileField'), visible: can(me, ...Permissions.planVisits, ...Permissions.warehouseWork, ...Permissions.approveCustomers, ...Permissions.approveReturns, ...Permissions.managePayments, ...Permissions.liveMap) },
    { id: 'purchasing', label: t('web.tab.purchasing'), visible: shows('orders') && can(me, ...Permissions.manageWarehouses) },
    { id: 'accounting', label: t('web.tab.accounting'), visible: can(me, ...Permissions.reports, ...Permissions.managePayments) },
    { id: 'statements', label: t('web.tab.statements'), visible: can(me, ...Permissions.reports) },
    { id: 'documents', label: t('web.tab.documents'), visible: can(me, ...Permissions.reports, ...Permissions.managePayments, ...Permissions.finalizeOrders) },
    { id: 'advancedReports', label: t('web.tab.advancedReports'), visible: can(me, ...Permissions.reports) },
    { id: 'bi', label: t('web.tab.bi'), visible: can(me, ...Permissions.reports) },
    { id: 'systemSettings', label: t('web.tab.systemSettings'), visible: can(me, ...Permissions.assignRoles) },
    { id: 'integrations', label: t('web.tab.integrations'), visible: can(me, ...Permissions.assignRoles) },
    { id: 'account', label: t('web.tab.account'), visible: true },
  ]
  const pages = tabs.filter((x) => x.visible).map((x) => x.id)
  const open = (id: string) => setTab(id as Tab)
  // Quick create: only what the page itself would offer this user.
  const make: { id: Tab; label: string; may: readonly string[] }[] = [
    { id: 'orders', label: t('web.nav.order'), may: Permissions.createOrders },
    { id: 'payments', label: t('web.nav.payment'), may: Permissions.recordPayments },
    { id: 'customers', label: t('web.nav.customer'), may: Permissions.editCustomers },
    { id: 'visits', label: t('web.nav.visit'), may: Permissions.customers },
    { id: 'returns', label: t('web.nav.return'), may: Permissions.createReturns },
    { id: 'followups', label: t('web.nav.followUp'), may: Permissions.createFollowUps },
    { id: 'samples', label: t('web.nav.sample'), may: Permissions.recordSamples },
    { id: 'catalog', label: t('web.nav.product'), may: Permissions.manageCatalog },
    { id: 'users', label: t('web.nav.userNew'), may: Permissions.assignRoles },
  ]
  const create = make.filter((m) => pages.includes(m.id) && can(me, ...m.may)).map((m) => ({ id: m.id, label: m.label, onCreate: () => setTab(m.id, { create: true }) }))
  const readsCustomers = can(me, ...Permissions.customers)
  const findsOrders = pages.includes('orders')
  const findsProducts = pages.includes('catalog')
  const lang = useLang()
  const sources = useMemo(() => {
    void lang   // the headings are in the user's language
    return searchSources(admin, { customers: readsCustomers, orders: findsOrders, products: findsProducts }, {
      customer: (id) => { window.location.hash = customerFileHash(id) },
      order: (id, label) => setTab('orders', { open: { id, label } }),
      product: (id, label) => setTab('catalog', { open: { id, label } }),
    })
  }, [admin, readsCustomers, findsOrders, findsProducts, setTab, lang])
  const notificationsLabel = unread > 0 ? `${t('web.tab.notifications')} (${unread})` : t('web.tab.notifications')

  return (
    <Shell
      items={tabs}
      current={fileOf ? 'customers' : tab}
      onSelect={(id) => setTab(id as Tab)}
      notifications={{ id: 'notifications', label: notificationsLabel, count: unread }}
      email={account.email}
      company={account.tenantCode}
      onSignOut={() => void api.logout()}
      kiosk={me ? isTvOnly(me) : false}
      create={create}
      sources={sources}
      status={<Connection api={api} />}
    >
      {error && <p role="alert" className="p-6 text-sm text-red-700">{error}</p>}
      {me && fileOf && can(me, ...Permissions.customers) && <CustomerFilePage key={fileOf} admin={admin} customerId={fileOf} me={me} onBack={() => setTab('customers')} />}
      {me && fileOf && !can(me, ...Permissions.customers) && <section className="p-6"><Forbidden /></section>}
      {!fileOf && tab === 'home' && <HomePage account={account} admin={admin} me={me} shortcuts={tabs.filter((x) => x.visible && x.id !== 'home')} onOpen={(id) => setTab(id as Tab)} />}
      {me && !fileOf && tab === 'account' && <AccountPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'users' && <UsersPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'devices' && <DevicesPage admin={admin} />}
      {me && !fileOf && tab === 'customers' && <CustomersPage key={start.n} start={start} admin={admin} me={me} pages={pages} onOpen={open} />}
      {me && !fileOf && tab === 'map' && <LiveMapPage admin={admin} />}
      {me && !fileOf && tab === 'visits' && <VisitsPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'places' && <PlacesPage admin={admin} />}
      {me && !fileOf && tab === 'catalog' && <CatalogPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'orders' && <OrdersPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'warehouses' && <WarehousesPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'payments' && <PaymentsPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'cash' && <section className="p-6"><DailyCash admin={admin} /></section>}
      {me && !fileOf && tab === 'returns' && <ReturnsPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'transfers' && <TransfersPage admin={admin} />}
      {me && !fileOf && tab === 'samples' && <SamplesPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'followups' && <FollowUpsPage key={start.n} start={start} admin={admin} me={me} />}
      {me && !fileOf && tab === 'alerts' && <AlertsPage admin={admin} me={me} onChanged={refreshAlerts} />}
      {me && !fileOf && tab === 'route' && <RouteHistoryPage admin={admin} />}
      {me && !fileOf && tab === 'reports' && <ReportsPage admin={admin} />}
      {me && !fileOf && tab === 'feedback' && <FeedbackPage admin={admin} />}
      {me && !fileOf && tab === 'targets' && <TargetsPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'warehouse' && <WarehousePage admin={admin} me={me} />}
      {me && !fileOf && tab === 'wholesaler' && <WholesalerPage admin={admin} />}
      {me && !fileOf && tab === 'marketing' && <MarketingPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'regions' && <RegionsPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'audit' && <AuditPage admin={admin} />}
      {me && !fileOf && tab === 'clientErrors' && <ClientErrorsPage admin={admin} />}
      {me && !fileOf && tab === 'tv' && <TvPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'forms' && <FormsPage admin={admin} />}
      {me && !fileOf && tab === 'wording' && <WordingPage admin={admin} onSaved={(texts) => { setTextOverrides(texts); setWording(JSON.stringify(texts)) }} />}
      {me && !fileOf && tab === 'platform' && <PlatformPage admin={admin} />}
      {me && !fileOf && tab === 'approvals' && <ApprovalsPage admin={admin} me={me} pages={pages} onOpen={open} />}
      {me && !fileOf && tab === 'mobileField' && <MobileFieldPage admin={admin} me={me} pages={pages} onOpen={open} />}
      {me && !fileOf && tab === 'purchasing' && <PurchasingPage />}
      {me && !fileOf && tab === 'accounting' && <AccountingPage admin={admin} me={me} pages={pages} onOpen={open} />}
      {me && !fileOf && tab === 'statements' && <StatementsPage />}
      {me && !fileOf && tab === 'documents' && <DocumentsPage admin={admin} me={me} pages={pages} company={{ code: account.tenantCode, name: company?.name ?? null, phone: company?.supportPhone ?? null }} />}
      {me && !fileOf && tab === 'advancedReports' && <AdvancedReportsPage admin={admin} />}
      {me && !fileOf && tab === 'bi' && <BiPage admin={admin} pages={pages} onOpen={open} />}
      {me && !fileOf && tab === 'systemSettings' && <SystemSettingsPage admin={admin} me={me} pages={pages} company={{ ...(company ?? { industry: '', hiddenModules: [], texts: {} }), code: account.tenantCode }} onOpen={open} />}
      {me && !fileOf && tab === 'integrations' && <IntegrationsPage admin={admin} me={me} pages={pages} onOpen={open} />}
      {me && !fileOf && tab === 'notifications' && <NotificationsPage admin={admin} me={me} onChanged={refreshUnread} />}
    </Shell>
  )
}
