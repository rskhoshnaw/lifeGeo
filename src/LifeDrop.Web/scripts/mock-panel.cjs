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
const rest = (p) => /^\/followups\?limit/.test(p) ? A(7, (i) => ({ id: 'f' + i, ...cu(i), subject: ['پیگیری سفارش ماه', 'دریافت مانده حساب', 'Call back about offer'][i % 3], dueDate: '2026-12-2' + (3 + i), assigneeId: 'u' + i, assigneeEmail: rep(i), createdBy: 'm', status: ['pending', 'in_progress', 'completed', 'cancelled'][i % 4], isOverdue: i === 0, resultNote: i === 2 ? 'انجام شد' : null, cancelReason: null, createdAt: '2026-12-01T08:00:00Z' }))
  : /^\/samples\?limit/.test(p) ? A(6, (i) => ({ id: 's' + i, number: 'S-00' + i, ...cu(i), productCode: 'P-' + i, productName: 'کالای نمونه ' + i, unit: 'box', quantity: i + 1, recipientName: 'دکتر نمونه', batchNumber: 'B' + i, expiryDate: '2027-08-01', distributedByEmail: rep(i), status: i === 3 ? 'voided' : 'given', voidReason: i === 3 ? 'اشتباه' : null, createdAt: '2026-12-20T08:00:00Z' }))
  : /^\/transfers(\?|$)/.test(p) ? A(3, (i) => ({ id: 't' + i, number: 'T-00' + i, fromWarehouseCode: 'W1', fromWarehouseName: 'انبار مرکزی', toWarehouseCode: 'W2', toWarehouseName: 'انبار شهر', status: ['sent', 'received', 'cancelled'][i], note: null, createdByEmail: rep(i), createdAt: '2026-12-24T08:00:00Z', closeNote: null, items: A(2, (j) => ({ lineNo: j, productId: 'x' + j, productCode: 'P-' + j, productName: 'کالای نمونه ' + j, unit: 'box', bucket: 'sellable', quantity: 40 * (j + 1), receivedQuantity: null })) }))
  : /^\/users(\?|$)/.test(p) ? A(7, (i) => ({ id: 'u' + i, email: rep(i), roles: [i ? 'SalesRep' : 'SalesManager'], teamId: 't', teamName: 'تیم نمونه', regionId: 'r', activeSessions: i % 3, isActive: i !== 4, city: null, phoneType: null, phone: '07500000000' }))
  : /^\/products(\?|$)/.test(p) ? A(8, (i) => ({ id: 'x' + i, code: 'P-' + i, name: 'کالای نمونه ' + i, nameCkb: null, nameAr: null, nameEn: null, unit: 'box', currency: i % 3 ? 'IQD' : 'USD', basePrice: 1500 * (i + 1), status: i === 5 ? 'inactive' : 'active', specialty: null, manufacturer: 'شرکت نمونه', expiryDate: '2027-06-01', stockQty: 30 * i, inStock: i > 0, available: true, minStock: 40 }))
  : /^\/visit-plan\?/.test(p) ? A(7, (i) => ({ sup: 0, id: 'v' + i, userId: 'u' + i, ...cu(i), status: ['Planned', 'EnRoute', 'InVisit', 'Completed', 'Failed', 'Cancelled', 'Planned'][i], exceptionReason: null, scheduleDate: '2026-12-28', visitType: ['pharmacy', 'doctor'][i % 2], priority: ['high', 'normal', 'low'][i % 3], plannedTime: '10:30:00', isUnplanned: false, assigneeEmail: rep(i), sortOrder: i, postponeCount: 0, postponeReason: null, windowStatus: 'within', customerPriority: 'normal' }))
  : /^\/warehouse\/orders\?/.test(p) ? orders.slice(0, 3)
  : /^\/orders\/o/.test(p) ? { ...orders[0], items: A(3, (i) => ({ lineNo: i, productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + i, unit: 'box', quantity: 4 + i, listPrice: 1000, unitPrice: 900, lineTotal: 3600, discounts: [] })), history: [{ status: 'placed', actorEmail: rep(1), note: null, at: '2026-12-20T08:00:00Z' }], note: 'تحویل صبح', driverEmail: null, delivery: null }
  : /^\/returns\?/.test(p) ? A(5, (i) => ({ id: 'r' + i, number: 'RET-30' + i, ...cu(i), createdAt: '2026-12-22T08:00:00Z', items: [], total: 75000 * (i + 1), currency: 'IQD', status: ['requested', 'approved', 'rejected', 'cancelled', 'requested'][i], createdBy: 'u1', createdByEmail: rep(i) }))
  : undefined
// The pages of docs/PLANNED-FEATURES.md: the parts that have a real API.
const iqd = (total) => [{ currency: 'IQD', total }]
const counts = (i) => ({ visitsPlanned: 20, visitsCompleted: 18 - i, visitsFailed: 1, delayBase: 0, delayedVisits: 0, newCustomers: 1, approvedNewCustomers: 1, orders: 30 - 4 * i, ordersDelivered: 20 - 2 * i, ordersDeliveryFailed: i % 2, orderTotals: iqd(9e6 - i * 1.3e6), followUpBase: 0, followUpsOverdue: 0, paymentsConfirmed: iqd(5e6 - i * 8e5), paymentsWaiting: [], returnsApproved: 1, returnTotals: iqd(2e5), netSales: iqd(8.8e6 - i * 1.3e6) })
const extra = (p) => /^\/customers\/c\d/.test(p) ? custData(p.replace(/c(\d)/, (_, i) => gid(i)))
  : p.startsWith('/marketing/status') ? { whatsAppApi: false } : p.startsWith('/channels') ? { enabled: false, botUsername: null, telegramLinked: false }
  : p.startsWith('/settings/shift-alerts') ? { shiftWindowHours: 3, stationaryMinutes: 30 }
  : p.startsWith('/audit') ? ['payment.confirmed', 'return.rejected', 'order.finalized', 'customer.approved'].slice(0, /action=/.test(p) ? 2 : 4).map((action, i) => ({ id: 'a' + i, actorId: 'm', actorEmail: rep(i), action, entityType: 'x', entityId: 'x', occurredAt: '2026-12-28T0' + (5 + i) + ':20:00Z' }))
  : /^\/orders\/o\d/.test(p) ? { ...rest(p), ...orders[Number(p[9])], total: 10530, grossTotal: 10800, discountPercent: 2.5, paymentType: 'credit', invoiceNumber: 10042, invoiceYear: 2026, finalizedAt: '2026-12-20T09:00:00Z', createdByEmail: rep(1), items: A(3, (i) => ({ lineNo: i, productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + i, unit: 'box', quantity: 4 + i, bonus: i, listPrice: 1000, unitPrice: 900, lineTotal: 3600, batchNumber: 'B-7' + i, expiryDate: '2027-08-0' + (i + 1), discounts: [] })), history: ['placed', 'preparing', 'ready', 'handed_over', 'picked_up', 'on_the_way', 'delivered'].slice(0, 1 + Math.max(2, ['placed', 'preparing', 'ready', 'handed_over', 'picked_up', 'on_the_way', 'delivered'].indexOf(orders[Number(p[9])].status))).map((status, i) => ({ status, actorEmail: rep(i), note: null, at: `2026-12-20T${String(7 + i).padStart(2, '0')}:00:00Z` })) }
  : /^\/payments\/p\d/.test(p) ? { ...payments[Number(p[11])], history: [{ status: 'collected', actorEmail: rep(1), note: null, at: '2026-12-20T08:00:00Z' }] }
  : undefined
// The pages whose layout was renewed later (step 5.144, jobs B and C): warehouses, places, regions, targets, devices, roles, reports, alerts, forms, feedback.
const rate = (i) => ({ visitCompletion: 90 - 5 * i, visitFailure: 5, delay: 10 + i, orderDelivery: 94 - i, followUpOverdue: i ? 20 : null })
const cities = ['اربیل', 'سلیمانیه', 'دهوک', 'کرکوک', 'هولیر نمونه']
const wh = [['W1', 'انبار مرکزی', 'company'], ['W2', 'انبار شهر', 'company'], ['WH1', 'پخش نمونه', 'wholesaler']]
const saleRow = (name, i) => ({ id: name && String(i), name, orders: 48 - 9 * i, ordersDelivered: 40 - 8 * i, orderTotals: iqd(21e6 - i * 4e6), returnsApproved: 1, returnTotals: iqd(4e5), netSales: iqd(20.6e6 - i * 4e6) })
const range = { from: '2026-12-01', to: '2026-12-28' }
const later = (p) => p.startsWith('/warehouses?') ? wh.map(([code, name, kind], i) => ({ id: 'w' + i, code, name, kind, status: i === 1 ? 'inactive' : 'active', intakePolicy: i ? 'require_batch' : 'manager_approval', cityId: 'p' + i, cityName: cities[i], address: 'خیابان نمونه', phone: '0750 000 000' + i, customerId: i === 2 ? 'c2' : null, customerName: i === 2 ? names[2] : null }))
  : p.startsWith('/warehouses/stock') ? wh.slice(0, 2).flatMap(([code, name], w) => A(7, (i) => ({ warehouseId: 'w' + w, warehouseCode: code, warehouseName: name, cityId: 'p' + w, cityName: cities[w], productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + (i + 1), unit: 'box', quantity: 30 * i, counted: i !== 6, minStock: 50, reserved: i, damaged: i === 2 ? 4 : 0, expiryDate: ['2026-12-10', '2027-02-01', '2027-11-01'][i % 3] })))
  : p.startsWith('/warehouses/movements') ? A(5, (i) => ({ warehouseId: 'w0', warehouseCode: 'W1', warehouseName: 'انبار مرکزی', productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + (i + 1), unit: 'box', opening: 100, in: 40, out: -25 * i, closing: 140 - 25 * i }))
  : p.startsWith('/city-warehouses') ? cities.slice(0, 3).map((cityName, i) => ({ cityId: 'p' + i, cityName, warehouseId: 'w' + (i % 2), warehouseName: wh[i % 2][1] }))
  : p.startsWith('/products/expiry-flags') ? A(8, (i) => ({ id: 'x' + i, code: 'P-' + i, name: 'کالای نمونه ' + (i + 1), tracksExpiry: i % 2 === 0 }))
  : p.startsWith('/shortages') ? { days: 30, products: A(2, (i) => ({ productId: 'x' + i, code: 'P-' + i, name: 'کالای نمونه ' + (i + 1), reports: 3 - i, customers: 2, lastReportedAt: '2026-12-27T08:00:00Z' })), open: A(3, (i) => ({ id: 'h' + i, ...cu(i), productId: 'x0', productCode: 'P-0', productName: 'کالای نمونه 1', note: i ? null : 'یک هفته نبود', reportedByEmail: rep(i), createdAt: '2026-12-27T08:00:00Z' })) }
  : /^\/places\?.*kind=city/.test(p) ? cities.map((name, i) => ({ id: 'p' + i, parentId: null, kind: 'city', name, nameCkb: name, nameAr: null, nameEn: ['Erbil', 'Sulaymaniyah', 'Duhok', 'Kirkuk', 'Sample'][i], status: i === 4 ? 'inactive' : 'active', mergedInto: null, childCount: 12 - i, hidePrices: i === 2, provinceId: i < 3 ? 'pr0' : null, provinceName: i < 3 ? 'استان نمونه' : null }))
  : p.startsWith('/places?') ? A(4, (i) => ({ id: 'n' + i, parentId: 'p0', kind: 'neighbourhood', name: 'محلهٔ نمونه ' + (i + 1), nameCkb: null, nameAr: null, nameEn: null, status: 'active', mergedInto: null, childCount: i }))
  : p.startsWith('/provinces') ? ['استان نمونه', 'استان دوم'].map((name, i) => ({ id: 'pr' + i, name, nameCkb: null, nameAr: null, nameEn: null, cityCount: i ? 0 : 3 }))
  : /^\/regions/.test(p) ? ['منطقهٔ شمال', 'منطقهٔ شرق'].map((name, i) => ({ id: i ? 'r2' : 'r', name, hidePrices: !!i }))
  : /^\/teams/.test(p) ? ['تیم نمونه', 'تیم دوم'].map((name, i) => ({ id: i ? 't2' : 't', name, regionId: i ? 'r2' : 'r', leaderUserId: null, leaderEmail: i ? null : rep(0) }))
  : p.startsWith('/targets/cities') ? cities.slice(0, 4).map((cityName, i) => ({ cityId: 'p' + i, cityName, productId: 'x0', productCode: 'P-0', productName: 'کالای نمونه 1', unit: 'box', target: i === 3 ? null : 200, actual: 210 - 60 * i }))
  : p.startsWith('/targets') ? A(8, (i) => ({ userId: 'u' + (i % 4), userEmail: rep(i % 4), productId: 'x' + (i % 2), productCode: 'P-' + (i % 2), productName: 'کالای نمونه ' + (i % 2 + 1), unit: 'box', target: i === 7 ? null : 100, actual: 115 - 14 * i }))
  : p.startsWith('/devices') ? A(5, (i) => ({ id: 'd' + i, userId: 'u' + i, userEmail: rep(i), label: 'Android 15', platform: i % 2 ? 'ios' : 'android', appVersion: '1.4.' + i, status: /status=(\w+)/.exec(p)?.[1] ?? ['pending', 'approved', 'blocked'][i % 3], registeredAt: '2026-12-20T08:00:00Z', adminLabel: i ? null : 'گوشی شرکت', model: 'نمونه ' + i, osVersion: '15' }))
  : p.startsWith('/permissions') ? perms.map((key) => ({ key, group: key.split('.')[0] })) : /^\/roles/.test(p) ? ['SalesManager', 'Supervisor', 'SalesRep', 'نقش نمونه'].map((name, i) => ({ id: 'r' + i, name, dataScope: ['tenant', 'region', 'own', 'own'][i], permissions: perms.slice(0, 60 - 15 * i), userCount: [1, 2, 6, 0][i], isDefault: i < 3, requiresDeviceBinding: i > 0 }))
  : p.startsWith('/reports/sales?') ? { ...range, by: /by=(\w+)/.exec(p)[1], total: saleRow(null, 0), rows: (p.includes('by=warehouse') ? ['انبار مرکزی', 'انبار شهر'] : ['اربیل', 'سلیمانیه', 'دهوک', 'کرکوک', null]).map(saleRow) }
  : p.startsWith('/reports/visits?') ? { ...range, truncated: false, rows: A(6, (i) => ({ visitId: 'v' + i, date: '2026-12-2' + i, arrivedAt: '2026-12-2' + i + 'T07:10:00Z', userId: 'u' + i, email: rep(i), teamName: 'تیم نمونه', customerId: 'c' + i, code: 'C-' + i, name: names[i % 5], type: 'pharmacy', city: cities[i % 4], status: i === 3 ? 'Failed' : 'Completed', unplanned: i === 1, outcome: i === 3 ? null : 'products_presented', note: i ? null : 'یادداشت نمونه' })) }
  : p.startsWith('/reports/visit-counts') ? { ...range, customers: 5, completed: 14, failed: 1, truncated: false, rows: names.map((name, i) => ({ customerId: 'c' + i, code: 'C-' + i, name, type: 'pharmacy', completed: 5 - i, failed: i === 3 ? 1 : 0, visitors: 1 + (i % 2), lastVisit: '2026-12-2' + i })) }
  : p.startsWith('/reports/visit-impact') ? ((r) => ({ ...range, days: 14, total: { ...r(0), userId: '', email: null, completed: 60, matured: 50, withOrder: 30, rate: 60 }, rows: A(4, r) }))((i) => ({ userId: 'u' + i, email: rep(i), teamName: 'تیم نمونه', completed: 18 - i, matured: 15, withOrder: 10 - i, rate: 67 - 7 * i }))
  : p.startsWith('/reports/new-customers') ? ((r) => ({ fromMonth: '2026-11-01', toMonth: '2026-12-01', months: [r('2026-12-01', 0, null, 6), r('2026-11-01', 0, null, 3)], rows: [r('2026-12-01', 0, rep(0), 4), r('2026-12-01', 1, rep(1), 2), r('2026-11-01', 0, rep(0), 3)] }))((month, i, email, total) => ({ userId: 'u' + i, email, teamName: 'تیم نمونه', month, total, approved: total - 1, cooperates: 1, notCooperates: 1, withLocation: total, byType: { Pharmacy: total - 1, Doctor: 1 } }))
  : p.startsWith('/reports/kpi-compare') ? ((m) => ({ userId: 'm', email: rep(0), month: '2026-12', current: m('2026-12', 0), previous: m('2026-11', 1), lastYear: m('2025-12', 2), trend: ['2026-10', '2026-11', '2026-12'].map((x, i) => m(x, 2 - i)) }))((month, i) => ({ month, counts: counts(i), rates: rate(i) }))
  : p.startsWith('/reports/kpis') ? { ...range, ...data0(p), total: { ...data0(p).total, userId: '', email: null, teamName: null, counts: { ...counts(0), ...data0(p).total.counts, visitsFailed: 7, delayBase: 94, delayedVisits: 12, approvedNewCustomers: 3, followUpBase: 20, samples: 24 }, rates: { visitCompletion: 64.4, visitFailure: 4.8, delay: 12.8, orderDelivery: 95.8, followUpOverdue: 15 } }, users: A(5, (i) => ({ userId: 'u' + i, email: rep(i), teamName: 'تیم نمونه', counts: { ...counts(i), samples: i }, rates: rate(i) })), alerts: ['gps_mocked', 'visit_delayed'].map((kind, i) => ({ kind, category: i ? 'operational' : 'security', total: 6 - i, handled: 4, valid: 2, suspicious: 1, fraud: 1 - i })) }
  : /^\/saved-reports\/\w+\/runs/.test(p) ? A(2, (i) => ({ id: 'n' + i, reportId: 's0', trigger: i ? 'manual' : 'schedule', status: i ? 'failed' : 'ok', errorCode: null, ...range, ranAt: '2026-12-28T05:00:00Z' }))
  : p.startsWith('/saved-reports') ? ['گزارش هفتگی', 'گزارش ماه'].map((name, i) => ({ id: 's' + i, name, range: i ? 'last_month' : 'last_7_days', from: null, to: null, regionId: null, teamId: null, customerType: null, createdAt: '2026-12-05T06:00:00Z', schedule: i ? null : { frequency: 'weekly', weekday: 1, dayOfMonth: null, hour: 8, isActive: true, nextRunAt: '2027-01-04T05:00:00Z', lastRunAt: null } }))
  : /^\/alerts\?/.test(p) ? ['gps_mocked', 'followup_overdue', 'visit_delayed', 'impossible_speed', 'new_device'].map((kind, i) => ({ id: 'a' + i, kind, category: i % 3 ? 'operational' : 'security', severity: 'warning', subjectEmail: rep(i), customerCode: i ? 'C-' + i : null, customerName: i ? names[i] : null, detail: null, status: /status=(\w+)/.exec(p)?.[1] ?? ['new', 'seen', 'handled'][i % 3], occurredAt: '2026-12-28T06:0' + i + ':00Z', handledByEmail: null, handledNote: i === 2 ? 'با مشتری تماس گرفته شد' : null, evidence: i ? null : '{"speedKmh":600}', handledOutcome: null }))
  : p.startsWith('/form-fields') ? ['موجودی قفسه', 'امتیاز مشتری', 'تاریخ مراجعه'].map((labelFa, i) => ({ id: 'q' + i, key: 'field_' + i, type: ['number', 'choice', 'date'][i], appliesTo: ['pharmacy', 'all', 'doctor'][i], labelEn: null, labelCkb: null, labelAr: null, labelFa, options: i === 1 ? ['خوب', 'متوسط'] : [], isRequired: i === 0, sortOrder: i, isActive: i !== 2 }))
  : p.startsWith('/feedback?') || p === '/feedback' ? A(4, (i) => ({ id: 'b' + i, kind: ['suggestion', 'complaint', 'note', 'complaint'][i], body: 'متن نمونهٔ بازخورد شمارهٔ ' + (i + 1) + ' از کاربر میدان', status: ['new', 'in_review', 'done', 'new'][i], createdAt: '2026-12-2' + i + 'T08:00:00Z', updatedAt: '2026-12-2' + i + 'T08:00:00Z', userId: 'u' + i, userEmail: rep(i), ...cu(i), photoIds: [], replies: i === 1 ? [{ id: 'y', userId: 'm', userEmail: 'manager@example.com', body: 'در حال بررسی است.', createdAt: '2026-12-22T09:00:00Z' }] : [] }))
  : p.startsWith('/company/wording') ? { texts: {} }
  : undefined
const data = (p) => later(p) ?? extra(p) ?? rest(p) ?? custData(p) ?? data0(p)
const data0 = (p) => p === '/me' ? { id: 'm', email: 'manager@example.com', roles: ['SalesManager'], permissions: perms }
  : p.startsWith('/auth/') ? { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' }
  : p.startsWith('/company-config') ? { tenantCode: 'DEMO', name: 'DEMO', industry: 'pharma', hiddenModules: [], texts: {} }
  : /^\/orders(\?|$)/.test(p) ? orders : /^\/payments(\?|$)/.test(p) ? payments : /^\/customers\?/.test(p) ? customers
  : p.startsWith('/reports/daily-cash') ? [22, 23, 24, 25, 26, 27, 28].flatMap((d, i) => [{ day: '2026-12-' + d, currency: 'IQD', cashSales: [5, 7, 6, 9, 8, 11, 12][i] * 1e6, creditSales: [6, 7, 7, 9, 9, 10, 9.5][i] * 1e6, received: [7, 10, 9, 13, 14, 16, 18][i] * 1e6, paidOut: 0 }, { day: '2026-12-' + d, currency: 'USD', cashSales: 100 * i, creditSales: 50, received: 80 * i, paidOut: 0 }])
  : p.startsWith('/reports/kpis') ? { total: { counts: { visitsPlanned: 146, visitsCompleted: 94, orders: 142, ordersDelivered: 68, ordersDeliveryFailed: 3, orderTotals: [{ currency: 'IQD', total: p.includes('from=2026-12-28') ? 28450000 : 24100000 }, { currency: 'USD', total: 1840 }], paymentsConfirmed: [{ currency: 'IQD', total: 12400000 }], paymentsWaiting: [{ currency: 'IQD', total: 3150000 }], returnsApproved: 2, returnTotals: [{ currency: 'IQD', total: 850000 }], newCustomers: 4, followUpsOverdue: 3, netSales: [{ currency: 'IQD', total: 23600000 }] }, rates: { visitCompletion: 64.4 } }, users: [], alerts: [] }
  : p.startsWith('/live-map') ? Array.from({ length: 18 }, (_, i) => ({ userId: 'u' + i, email: 'rep' + i + '@example.com', teamName: null, shiftStartedAt: '2026-12-28T05:00:00Z', lastUpdateAt: new Date(Date.now() - (i < 14 ? 1 : 40) * 60000).toISOString(), isLive: i < 14, precise: true, latitude: 36.15 + (i % 5) * 0.02, longitude: 43.95 + (i % 7) * 0.02, accuracyMeters: 9, isMocked: false, lastCustomerName: names[i % 5], lastVisitAt: '2026-12-28T07:00:00Z' }))
  : p.startsWith('/orders/export') ? 'status,currency,discount_percent,product_code,product,unit,quantity,line_total\n' + [['P-1', 'محلول نمونه 1L', 640, 8960000], ['P-2', 'Vitamin D3 Sample', 310, 7440000], ['P-3', 'کالای نمونه ۳', 1120, 5600000], ['P-0', 'کالای نمونه ۱', 90, 2100000]].map((x) => ['placed', 'IQD', 0, x[0], x[1], 'pcs', x[2], x[3]].join(',')).join('\n')
  : p.startsWith('/warehouses/expiring') ? [-3, 12].map((d) => ({ warehouseId: 'w1', warehouseCode: 'W1', warehouseName: 'انبار نمونه', productId: 'x', productCode: 'P-1', productName: 'کالای نمونه', unit: 'box', batchNumber: 'B1', expiryDate: '2027-01-09', quantity: 30, daysLeft: d }))
  : p.startsWith('/returns?') ? [{ id: 'r1', number: 'RET-301', createdAt: '2026-12-22T08:00:00Z', items: [], customerId: 'c1', customerName: names[1], total: 75000, currency: 'IQD', status: 'requested' }]
  : p.includes('suggested-order') ? { lastOrderAt: null, lastOrder: [], frequent: [] }
  : p.includes('unread') ? { count: 4 } : p.includes('count') ? { count: 3, new: 3 } : []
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
