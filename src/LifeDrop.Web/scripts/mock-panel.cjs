// Shows the built panel with made-up data, without a server, to take screenshots (plan step 5.144). Never put real company data here.
// npm run build && (npx vite preview --port 4173 &) ; node scripts/mock-panel.cjs orders,payments [out-dir]
//   THEME=pine-light|pine-dark|current-light|current-dark  LANG_=fa|en|ar|ckb|tr  W=390  H=844
// Every page id is in src/components/nav.ts. A page wider than the window is reported as OVERFLOW.
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
// Every permission the panel knows (read from admin.ts), so all pages show; give PERMS=a,b to look as somebody with less.
const source = readFileSync(join(__dirname, '../src/api/admin.ts'), 'utf8')
const from = source.indexOf('export const Permissions')
const perms = process.env.PERMS?.split(',') ?? [...new Set(source.slice(from, source.indexOf('\n}', from)).match(/'[a-z]+(\.[a-z]+)+'/g).map((x) => x.slice(1, -1)))]
const names = ['داروخانهٔ نمونه ۱', 'داروخانهٔ نمونه ۲', 'فروشگاه نمونه ۳', 'داروخانهٔ نمونه ۴', 'فروشگاه نمونه ۵']
const st = ['placed', 'delivered', 'preparing', 'cancelled', 'delivered']
const orders = names.map((n, i) => ({ id: 'o' + i, number: 'ORD-100' + i, customerId: 'c' + i, customerCode: 'C-' + i, customerName: n, warehouseName: 'انبار نمونه', total: 125000 * (i + 1), currency: 'IQD', status: st[i], createdAt: '2026-12-2' + i + 'T08:00:00Z' }))
const payments = names.map((n, i) => ({ id: 'p' + i, number: 'PAY-20' + i, customerId: 'c' + i, customerCode: 'C-' + i, customerName: n, method: 'cash', direction: 'in', amount: 90000 * (i + 1), currency: 'IQD', status: 'collected', createdAt: '2026-12-2' + i + 'T08:00:00Z' }))
const customers = names.map((n, i) => ({ id: 'c' + i, type: 'pharmacy', code: 'C-' + i, name: n, status: 'located', createdAt: '2026-12-01T08:00:00Z', regionId: 'r', approvalStatus: 'approved', phone: null, address: null, placeId: null, placePath: null, priority: 'normal' }))
const gid = (i) => `1111111${i}-1111-4111-8111-111111111111`
const full = names.map((n, i) => ({ ...customers[i], id: gid(i), type: ['pharmacy', 'Doctor', 'Wholesaler', 'pharmacy', 'MedicalAssistant'][i], specialty: i === 1 ? 'pediatrics' : null, approvalStatus: i === 3 ? 'pending' : 'approved', phone: '0750 000 000' + i, phone2: i ? null : '0770 000 0000', address: 'خیابان نمونه، کنار پل', contactName: 'شخص نمونه', notes: 'یکشنبه‌ها پرداخت می‌کند', ownerEmail: 'rep' + i + '@example.com', createdByEmail: 'manager@example.com', priority: ['high', 'normal', 'low', 'normal', 'normal'][i], placePath: [{ id: 'p1', kind: 'city', name: 'شهر نمونه' }, { id: 'p2', kind: 'neighbourhood', name: 'محلهٔ نمونه' }], placeId: 'p2' }))
const custData = (p) => {
  const c = p.match(/^\/customers\/([0-9a-f-]{36})(.*)$/)
  if (/^\/customers\?/.test(p)) return full
  if (p.startsWith('/customer-approvals')) return [full[3]]
  if (p.startsWith('/customers/segments')) return full.map((x, i) => ({ id: x.id, code: x.code, name: x.name, city: 'شهر نمونه', segment: ['A', 'B', 'C', 'C', 'none'][i], orders: 9 - 2 * i, lastOrderAt: '2026-12-20T08:00:00Z', priority: x.priority, suggestedPriority: 'normal' }))
  if (p.startsWith('/customers/lapsed')) return [{ id: gid(2), code: 'C-2', name: names[2], city: 'شهر نمونه', phone: '0750', lastOrderAt: '2026-10-20T08:00:00Z', days: 69 }]
  if (p.startsWith('/customers/map')) return [{ id: gid(0), code: 'C-0', name: names[0], type: 'pharmacy', latitude: 36.19, longitude: 44.01, geofenceRadiusMeters: 50 }]
  if (p.startsWith('/payments?customerId')) return payments
  if (p.startsWith('/samples?')) return []
  if (p.startsWith('/followups?')) return [{ id: 'f1', customerId: gid(0), customerCode: 'C-0', customerName: names[0], subject: 'تماس دوباره', createdAt: '2026-12-15T08:00:00Z', closedAt: null, assignedEmail: 'rep0@example.com', dueDate: '2026-12-20', status: 'pending', isOverdue: true }]
  if (!c) return undefined
  if (c[2] === '') return full.find((x) => x.id === c[1])
  if (c[2].startsWith('/history')) return { visits: [{ id: 'v1', date: '2026-12-21', status: 'Completed', visitType: 'pharmacy', userEmail: 'rep0@example.com', checkInAt: '2026-12-21T07:10:00Z', checkOutAt: '2026-12-21T07:35:00Z', outcome: 'products_presented', note: 'یادداشت نمونه', reason: null }, { id: 'v2', date: '2026-12-29', status: 'Planned', visitType: 'pharmacy', userEmail: 'rep0@example.com', checkInAt: null, checkOutAt: null, outcome: null, note: null, reason: null }],
    orders: orders.map((o, i) => ({ ...o, pricesHidden: false, createdByEmail: 'rep0@example.com', lines: [{ productName: 'محلول نمونه 1L', quantity: 10, deliveredQuantity: i === 1 ? 7 : null }, { productName: 'Vitamin D3 Sample', quantity: 4, deliveredQuantity: null }] })) }
  if (/^\/balance/.test(c[2])) return { customerId: c[1], items: [{ currency: 'IQD', delivered: 5e6, confirmed: 3e6, collected: 0, balance: 1250000, returned: 0 }, { currency: 'USD', delivered: 0, confirmed: 0, collected: 0, balance: -120, returned: 0 }] }
  if (/^\/statement/.test(c[2])) return { customerId: c[1], lines: [] }
  if (/^\/whatsapp/.test(c[2])) return { optIn: false, at: null }
  return undefined
}
const A = (n, f) => Array.from({ length: n }, (_, i) => f(i)), rep = (i) => 'rep' + (i % 5) + '@example.com', cu = (i) => ({ customerId: 'c' + (i % 5), customerCode: 'C-' + (i % 5), customerName: names[i % 5] })
const rest = (p) => /^\/warehouses\?/.test(p) ? [['W1', 'انبار مرکزی', 'company', 'شهر نمونه'], ['W2', 'انبار شهر', 'company', 'شهر دوم'], ['Z1', 'مذخر نمونه', 'wholesaler', 'شهر نمونه'], ['Z2', 'مذخر قدیمی', 'wholesaler', null]].map((w, i) => ({ id: 'w' + (i + 1), code: w[0], name: w[1], kind: w[2], cityName: w[3], status: i === 1 ? 'inactive' : 'active', address: i ? null : 'خیابان نمونه، پلاک ۱', phone: i ? null : '0750 000 0000', intakePolicy: i ? 'manager_approval' : 'require_batch', customerId: i === 2 ? 'c1' : null, customerName: i === 2 ? names[2] : null }))
  : /^\/warehouses\/w\d\/staff/.test(p) ? A(2, (i) => ({ userId: 'u' + i, email: rep(i) }))
  : p.startsWith('/city-warehouses') ? A(4, (i) => ({ cityId: 'p' + i, cityName: 'شهر ' + (i + 1), warehouseId: 'w' + (i < 3 ? 1 : 2), warehouseName: 'انبار ' + (i < 3 ? 'مرکزی' : 'شهر') }))
  : p.startsWith('/warehouses/movements') ? A(6, (i) => ({ warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'انبار مرکزی', productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + i, unit: 'box', opening: 100, in: 20 * i, out: -5 * i, closing: 100 + 15 * i }))
  : p.startsWith('/products/expiry') || p.includes('expiry-flags') ? A(9, (i) => ({ id: 'x' + i, code: 'P-' + i, name: 'کالای نمونه ' + i, tracksExpiry: i % 2 === 0 }))
  : p.startsWith('/shortages') ? { days: 30, products: A(3, (i) => ({ productId: 'x' + i, code: 'P-' + i, name: 'کالای نمونه ' + i, reports: 3 - i, customers: 3 - i, lastReportedAt: '2026-12-20T08:00:00Z' })), open: A(4, (i) => ({ id: 'h' + i, ...cu(i), productId: 'x', productCode: 'P-' + i, productName: 'کالا', note: i ? null : 'قفسه خالی بود', reportedByEmail: rep(i), createdAt: '2026-12-20T08:00:00Z' })) }
  : p.startsWith('/provinces') ? [['استان نمونه', 4], ['استان دوم', 2], ['استان خالی', 0]].map((x, i) => ({ id: 'pv' + i, name: x[0], nameCkb: null, nameAr: null, nameEn: null, cityCount: x[1] }))
  : /^\/places\?/.test(p) ? A(7, (i) => ({ id: 'p' + i, parentId: p.includes('parentId') ? 'p0' : null, kind: p.includes('parentId') ? 'neighbourhood' : 'city', name: (p.includes('parentId') ? 'محلهٔ ' : 'شهر ') + (i + 1), nameCkb: 'شاری ' + (i + 1), nameAr: 'مدينة ' + (i + 1), nameEn: 'City ' + (i + 1), status: i === 5 ? 'inactive' : 'active', mergedInto: null, childCount: 7 - i, hidePrices: i === 2, provinceId: i < 6 ? 'pv' + (i >> 2) : null, provinceName: i < 6 ? ['استان نمونه', 'استان دوم'][i >> 2] : null }))
  : /^\/regions/.test(p) ? A(4, (i) => ({ id: i ? 'r' + i : 'r', name: 'منطقهٔ ' + (i + 1), hidePrices: i === 1 }))
  : /^\/teams/.test(p) ? A(4, (i) => ({ id: i ? 't' + i : 't', name: 'تیم ' + (i + 1), regionId: i ? 'r' + i : 'r', leaderUserId: null, leaderEmail: i % 2 ? null : 'supervisor@example.com' }))
  : /^\/targets/.test(p) ? A(12, (i) => ({ userId: 'u' + (i % 6), userEmail: 'rep' + (i % 6) + '@example.com', cityId: 'p' + (i % 6), cityName: 'شهر ' + (i % 6 + 1), productId: 'x' + (i % 3), productCode: 'P-' + (i % 3), productName: 'کالای نمونه ' + (i % 3), unit: 'box', target: i % 6 === 5 ? null : 100, actual: 25 * (i % 6) + 10 }))
  : /^\/devices/.test(p) ? A(6, (i) => ({ id: 'd' + i, userId: 'u' + i, userEmail: rep(i), label: ['Galaxy A54', 'iPhone 13'][i % 2], platform: ['android', 'ios'][i % 2], appVersion: '1.9.' + i, osVersion: '15', model: 'SM-' + i, adminLabel: i === 1 ? 'گوشی فروش شمال' : null, status: p.includes('status=') ? p.match(/status=(\w+)/)[1] : ['pending', 'approved', 'blocked'][i % 3], registeredAt: '2026-12-2' + i + 'T08:00:00Z' }))
  : p.startsWith('/permissions') ? perms.map((key) => ({ key, group: key.split('.')[0] }))
  : /^\/followups\?limit/.test(p) ? A(7, (i) => ({ id: 'f' + i, ...cu(i), subject: ['پیگیری سفارش ماه', 'دریافت مانده حساب', 'Call back about offer'][i % 3], dueDate: '2026-12-2' + (3 + i), assigneeId: 'u' + i, assigneeEmail: rep(i), createdBy: 'm', status: ['pending', 'in_progress', 'completed', 'cancelled'][i % 4], isOverdue: i === 0, resultNote: i === 2 ? 'انجام شد' : null, cancelReason: null, createdAt: '2026-12-01T08:00:00Z' }))
  : /^\/samples\?limit/.test(p) ? A(6, (i) => ({ id: 's' + i, number: 'S-00' + i, ...cu(i), productCode: 'P-' + i, productName: 'کالای نمونه ' + i, unit: 'box', quantity: i + 1, recipientName: 'دکتر نمونه', batchNumber: 'B' + i, expiryDate: '2027-08-01', distributedByEmail: rep(i), status: i === 3 ? 'voided' : 'given', voidReason: i === 3 ? 'اشتباه' : null, createdAt: '2026-12-20T08:00:00Z' }))
  : /^\/transfers(\?|$)/.test(p) ? A(3, (i) => ({ id: 't' + i, number: 'T-00' + i, fromWarehouseCode: 'W1', fromWarehouseName: 'انبار مرکزی', toWarehouseCode: 'W2', toWarehouseName: 'انبار شهر', status: ['sent', 'received', 'cancelled'][i], note: null, createdByEmail: rep(i), createdAt: '2026-12-24T08:00:00Z', closeNote: null, items: A(2, (j) => ({ lineNo: j, productId: 'x' + j, productCode: 'P-' + j, productName: 'کالای نمونه ' + j, unit: 'box', bucket: 'sellable', quantity: 40 * (j + 1), receivedQuantity: null })) }))
  : /^\/users(\?|$)/.test(p) ? A(7, (i) => ({ id: 'u' + i, email: rep(i), roles: [i ? 'SalesRep' : 'SalesManager'], teamId: 't', teamName: 'تیم نمونه', regionId: 'r', activeSessions: i % 3, isActive: i !== 4, city: null, phoneType: null, phone: '07500000000' }))
  : /^\/products(\?|$)/.test(p) ? A(8, (i) => ({ id: 'x' + i, code: 'P-' + i, name: 'کالای نمونه ' + i, nameCkb: null, nameAr: null, nameEn: null, unit: 'box', currency: i % 3 ? 'IQD' : 'USD', basePrice: 1500 * (i + 1), status: i === 5 ? 'inactive' : 'active', specialty: null, manufacturer: 'شرکت نمونه', expiryDate: '2027-06-01', stockQty: 30 * i, inStock: i > 0, available: true, minStock: 40 }))
  : /^\/visit-plan\?/.test(p) ? A(7, (i) => ({ sup: 0, id: 'v' + i, userId: 'u' + i, ...cu(i), status: ['Planned', 'EnRoute', 'InVisit', 'Completed', 'Failed', 'Cancelled', 'Planned'][i], exceptionReason: null, scheduleDate: '2026-12-28', visitType: ['pharmacy', 'doctor'][i % 2], priority: ['high', 'normal', 'low'][i % 3], plannedTime: '10:30:00', isUnplanned: false, assigneeEmail: rep(i), sortOrder: i, postponeCount: 0, postponeReason: null, windowStatus: 'within', customerPriority: 'normal' }))
  : /^\/warehouse\/orders\?/.test(p) ? orders.slice(0, 3) : /^\/roles/.test(p) ? [{ id: 'r1', name: 'SalesRep', dataScope: 'own', permissions: perms.slice(0, 12), userCount: 6, isDefault: true }, { id: 'r2', name: 'Supervisor', dataScope: 'region', permissions: perms.slice(0, 20), userCount: 2, isDefault: true }, { id: 'r3', name: 'نقش نمونه', dataScope: 'tenant', permissions: perms.slice(0, 5), userCount: 0 }]
  : /^\/orders\/o/.test(p) ? { ...orders[0], items: A(3, (i) => ({ lineNo: i, productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + i, unit: 'box', quantity: 4 + i, listPrice: 1000, unitPrice: 900, lineTotal: 3600, discounts: [] })), history: [{ status: 'placed', actorEmail: rep(1), note: null, at: '2026-12-20T08:00:00Z' }], note: 'تحویل صبح', driverEmail: null, delivery: null }
  : /^\/returns\?/.test(p) ? A(5, (i) => ({ id: 'r' + i, number: 'RET-30' + i, ...cu(i), createdAt: '2026-12-22T08:00:00Z', items: [], total: 75000 * (i + 1), currency: 'IQD', status: ['requested', 'approved', 'rejected', 'cancelled', 'requested'][i], createdBy: 'u1', createdByEmail: rep(i) }))
  : undefined
const data = (p) => rest(p) ?? custData(p) ?? data0(p)
const data0 = (p) => p === '/me' ? { id: 'm', email: 'manager@example.com', roles: ['SalesManager'], permissions: perms }
  : p.startsWith('/auth/') ? { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' }
  : p.startsWith('/company-config') ? { tenantCode: 'DEMO', name: 'DEMO', industry: 'pharma', hiddenModules: [], texts: {} }
  : /^\/orders(\?|$)/.test(p) ? orders : /^\/payments(\?|$)/.test(p) ? payments : /^\/customers\?/.test(p) ? customers
  : p.startsWith('/reports/daily-cash') ? [22, 23, 24, 25, 26, 27, 28].flatMap((d, i) => [{ day: '2026-12-' + d, currency: 'IQD', cashSales: [5, 7, 6, 9, 8, 11, 12][i] * 1e6, creditSales: [6, 7, 7, 9, 9, 10, 9.5][i] * 1e6, received: [7, 10, 9, 13, 14, 16, 18][i] * 1e6, paidOut: 0 }, { day: '2026-12-' + d, currency: 'USD', cashSales: 100 * i, creditSales: 50, received: 80 * i, paidOut: 0 }])
  : p.startsWith('/reports/kpis') ? { total: { counts: { visitsPlanned: 146, visitsCompleted: 94, orders: 142, ordersDelivered: 68, ordersDeliveryFailed: 3, orderTotals: [{ currency: 'IQD', total: p.includes('from=2026-12-28') ? 28450000 : 24100000 }, { currency: 'USD', total: 1840 }], paymentsConfirmed: [{ currency: 'IQD', total: 12400000 }], paymentsWaiting: [{ currency: 'IQD', total: 3150000 }], returnsApproved: 2, newCustomers: 4, followUpsOverdue: 3, netSales: [{ currency: 'IQD', total: 23600000 }] }, rates: { visitCompletion: 64.4 } }, users: [], alerts: [] }
  : p.startsWith('/live-map') ? Array.from({ length: 18 }, (_, i) => ({ userId: 'u' + i, email: 'rep' + i + '@example.com', teamName: null, shiftStartedAt: '2026-12-28T05:00:00Z', lastUpdateAt: new Date(Date.now() - (i < 14 ? 1 : 40) * 60000).toISOString(), isLive: i < 14, precise: true, latitude: 36.15 + (i % 5) * 0.02, longitude: 43.95 + (i % 7) * 0.02, accuracyMeters: 9, isMocked: false, lastCustomerName: names[i % 5], lastVisitAt: '2026-12-28T07:00:00Z' }))
  : p.startsWith('/orders/export') ? 'status,currency,discount_percent,product_code,product,unit,quantity,line_total\n' + [['P-1', 'محلول نمونه 1L', 640, 8960000], ['P-2', 'Vitamin D3 Sample', 310, 7440000], ['P-3', 'کالای نمونه ۳', 1120, 5600000], ['P-0', 'کالای نمونه ۱', 90, 2100000]].map((x) => ['placed', 'IQD', 0, x[0], x[1], 'pcs', x[2], x[3]].join(',')).join('\n')
  : p.startsWith('/warehouses/expiring') ? [-3, 12].map((d) => ({ warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'انبار نمونه', productId: 'x', productCode: 'P-1', productName: 'کالای نمونه', unit: 'box', batchNumber: 'B1', expiryDate: '2027-01-09', quantity: 30, daysLeft: d }))
  : p.startsWith('/returns?') ? [{ id: 'r1', number: 'RET-301', createdAt: '2026-12-22T08:00:00Z', items: [], customerId: 'c1', customerName: names[1], total: 75000, currency: 'IQD', status: 'requested' }]
  : p.startsWith('/warehouses/stock') ? names.map((n, i) => ({ warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'انبار نمونه', cityId: null, cityName: null, productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + (i + 1), unit: 'pcs', quantity: 120 * i, counted: true, minStock: 50, reserved: 0 }))
  : p.includes('suggested-order') ? { lastOrderAt: null, lastOrder: [], frequent: [] }
  : p.startsWith('/shortages') ? { days: 30, products: [], open: [] }
  : p.includes('unread') ? { count: 4 } : p.includes('count') ? { count: 3 } : []
async function open(b, { theme = 'current-light', lang = 'fa', w = 1440, h = 900 }) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 }); ctx.setDefaultTimeout(6000)
  await ctx.addInitScript(([theme, lang]) => { localStorage.setItem('lifedrop.theme', theme); localStorage.setItem('lifedrop.lang', lang); for (const s of [sessionStorage]) { s.setItem('lifedrop.refresh', 'r'); s.setItem('lifedrop.account', JSON.stringify({ tenantCode: 'DEMO', email: 'manager@example.com' })) } }, [theme, lang])
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('PAGEERROR', theme, lang, e.message))
  await page.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname === '/' || u.pathname.startsWith('/assets') || /\.(svg|png|ico|woff2)$/.test(u.pathname)) return r.continue(); const d = data(u.pathname + u.search); return typeof d === 'string' ? r.fulfill({ body: d, contentType: 'text/csv; charset=utf-8' }) : r.fulfill({ json: d }) })
  await page.goto('http://localhost:4173/'); await page.waitForSelector('header nav', { state: 'attached' }); await page.waitForTimeout(500)
  return page
}
const jump = async (p, id) => { await p.keyboard.press('Control+k'); await p.waitForSelector('dialog[open]'); await p.click('#page-' + id); await p.waitForTimeout(400) }
module.exports = { open, jump, chromium }

if (require.main === module) (async () => {
  const [ids = 'orders', out = '/tmp'] = process.argv.slice(2)
  const b = await chromium.launch({ args: ['--use-gl=swiftshader'] })
  const o = { theme: process.env.THEME ?? 'pine-light', lang: process.env.LANG_ ?? 'fa', w: Number(process.env.W ?? 1440), h: Number(process.env.H ?? 900) }
  await Promise.all(ids.split(',').map(async (id) => {
    try {
      const p = await open(b, o)
      await jump(p, id)
      const extra = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (extra > 0) console.log(id, 'OVERFLOW', extra)
      await p.screenshot({ path: join(out, `panel-${id}-${o.lang}-${o.w}.png`), fullPage: true })
    } catch (e) {
      console.log(id, e.message.slice(0, 200))
    }
  }))
  await b.close()
})()
