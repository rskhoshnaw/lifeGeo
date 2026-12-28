import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Account, ApiClient } from './api/client.ts'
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
import { I18nProvider } from './components/I18n.tsx'
import { Shell } from './components/Shell.tsx'
import { dismissAsk } from './components/ask.tsx'
import { LoadFailed, NoAccess, Skeleton } from './components/states.tsx'
import { createRecordSearch, searchKinds, type RecordHit } from './components/recordSearch.ts'
import { setCurrentProfile, setTextOverrides, t, useLang } from './i18n.ts'

type Tab = 'home' | 'map' | 'visits' | 'users' | 'devices' | 'customers' | 'places' | 'catalog' | 'orders' | 'warehouses' | 'payments' | 'cash' | 'returns' | 'transfers' | 'samples' | 'followups' | 'alerts' | 'route' | 'reports' | 'targets' | 'warehouse' | 'wholesaler' | 'marketing' | 'regions' | 'audit' | 'clientErrors' | 'forms' | 'wording' | 'platform' | 'tv' | 'notifications' | 'feedback' | 'account'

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

  useEffect(() => api.onSignedOut(() => {
    dismissAsk()
    setAccount(null)
  }), [api])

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
  const setTab = (next: Tab) => {
    if (fileOf) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    setFileOf(null)
    setTabState(next)
    setTask(null)
  }
  // Quick create and the search of the top bar open a page together with its form or one record. The number makes the page start afresh each time, also when it is open already.
  const [task, setTask] = useState<{ tab: Tab; openId?: string } | null>(null)
  const [run, setRun] = useState(0)
  const start = (tab: Tab, openId?: string) => {
    setTab(tab)
    setTask({ tab, openId })
    setRun((n) => n + 1)
  }
  const isNew = (page: Tab) => task?.tab === page && task.openId === undefined
  const opened = (page: Tab) => (task?.tab === page ? task.openId : undefined)
  const [unread, setUnread] = useState(0)
  const [alertCount, setAlertCount] = useState(0)
  const [, setWording] = useState('')
  const [hiddenModules, setHiddenModules] = useState<string[]>([])

  // The company's profile (plan steps 4.3 and 4.48): a food distributor says shops and restaurants, a company may use its own wording and may switch parts of the product off.
  useEffect(() => {
    void api.companyProfile(account.tenantCode).then((profile) => {
      setCurrentProfile(profile.industry === 'food' ? 'food' : '')
      setTextOverrides(profile.texts)
      setHiddenModules(profile.hiddenModules)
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

  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    admin.me().then((m) => {
      setMe(m)
      setError(null)
      if (isTvOnly(m)) setTab('tv')   // a screen account opens on the wall screen
    }, (e: unknown) => setError(errorMessage(e)))
  }, [admin, attempt])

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
    { id: 'account', label: t('web.tab.account'), visible: true },
  ]
  const notificationsLabel = unread > 0 ? `${t('web.tab.notifications')} (${unread})` : t('web.tab.notifications')

  const visible = tabs.filter((x) => x.visible).map((x) => x.id)
  const quick = ([
    ['orders', t('web.orders.new'), Permissions.createOrders],
    ['payments', t('web.c360.newPayment'), Permissions.recordPayments],
    ['customers', t('web.customers.add'), Permissions.editCustomers],
    ['visits', t('web.quick.visit'), Permissions.customers],
    ['returns', t('web.c360.newReturn'), Permissions.createReturns],
    ['followups', t('web.c360.newFollowUp'), Permissions.createFollowUps],
    ['samples', t('web.c360.newSample'), Permissions.recordSamples],
    ['transfers', t('web.transfers.new'), null],
    ['catalog', t('web.catalog.newProduct'), Permissions.manageCatalog],
    ['users', t('web.users.new'), Permissions.assignRoles],
  ] as [Tab, string, string[] | null][])
    .filter(([id, , needs]) => visible.includes(id) && (needs === null || can(me, ...needs)))
    .map(([id, label]) => ({ id, label, run: () => start(id) }))
  const kinds = searchKinds(me, visible).join()
  const search = useMemo(() => (kinds ? createRecordSearch(admin, kinds.split(',') as RecordHit['kind'][]) : null), [admin, kinds])
  const openHit = (hit: RecordHit) => {
    if (hit.kind === 'customer') window.location.hash = customerFileHash(hit.id)
    else start(hit.kind === 'order' ? 'orders' : 'catalog', hit.id)
  }
  const mayReadFile = can(me, ...Permissions.customers)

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
      quick={quick}
      records={search ? { search, open: openHit } : undefined}
      connection={api}
      onRetry={refreshUnread}
    >
      {error && <div className="p-6"><LoadFailed message={error} onRetry={() => setAttempt((n) => n + 1)} /></div>}
      {fileOf && !me && !error && <div className="p-6"><Skeleton /></div>}
      {me && fileOf && !mayReadFile && <div className="p-6"><NoAccess /></div>}
      {me && fileOf && mayReadFile && <CustomerFilePage key={fileOf} admin={admin} customerId={fileOf} me={me} onBack={() => setTab('customers')} />}
      {!fileOf && tab === 'home' && <HomePage account={account} admin={admin} me={me} shortcuts={tabs.filter((x) => x.visible && x.id !== 'home')} onOpen={(id) => setTab(id as Tab)} />}
      {me && !fileOf && tab === 'account' && <AccountPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'users' && <UsersPage key={run} admin={admin} me={me} startNew={isNew('users')} />}
      {me && !fileOf && tab === 'devices' && <DevicesPage admin={admin} />}
      {me && !fileOf && tab === 'customers' && <CustomersPage key={run} admin={admin} me={me} startNew={isNew('customers')} pages={tabs.filter((x) => x.visible).map((x) => x.id)} onOpen={(id) => setTab(id as Tab)} />}
      {me && !fileOf && tab === 'map' && <LiveMapPage admin={admin} />}
      {me && !fileOf && tab === 'visits' && <VisitsPage key={run} admin={admin} me={me} startNew={isNew('visits')} />}
      {me && !fileOf && tab === 'places' && <PlacesPage admin={admin} />}
      {me && !fileOf && tab === 'catalog' && <CatalogPage key={run} admin={admin} me={me} startNew={isNew('catalog')} openId={opened('catalog')} />}
      {me && !fileOf && tab === 'orders' && <OrdersPage key={run} admin={admin} me={me} startNew={isNew('orders')} openId={opened('orders')} />}
      {me && !fileOf && tab === 'warehouses' && <WarehousesPage admin={admin} me={me} />}
      {me && !fileOf && tab === 'payments' && <PaymentsPage key={run} admin={admin} me={me} startNew={isNew('payments')} />}
      {me && !fileOf && tab === 'cash' && <section className="p-6"><DailyCash admin={admin} /></section>}
      {me && !fileOf && tab === 'returns' && <ReturnsPage key={run} admin={admin} me={me} startNew={isNew('returns')} />}
      {me && !fileOf && tab === 'transfers' && <TransfersPage key={run} admin={admin} startNew={isNew('transfers')} />}
      {me && !fileOf && tab === 'samples' && <SamplesPage key={run} admin={admin} me={me} startNew={isNew('samples')} />}
      {me && !fileOf && tab === 'followups' && <FollowUpsPage key={run} admin={admin} me={me} startNew={isNew('followups')} />}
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
      {me && !fileOf && tab === 'notifications' && <NotificationsPage admin={admin} me={me} onChanged={refreshUnread} />}
    </Shell>
  )
}
