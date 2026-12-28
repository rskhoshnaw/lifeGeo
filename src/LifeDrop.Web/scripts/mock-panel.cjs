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
  : /^\/warehouse\/orders\?/.test(p) ? orders.slice(0, 3) : /^\/roles/.test(p) ? [{ id: 'r1', name: 'SalesRep', dataScope: 'own', permissions: [], userCount: 6 }, { id: 'r2', name: 'Supervisor', dataScope: 'region', permissions: [], userCount: 2 }]
  : /^\/orders\/o/.test(p) ? { ...orders[0], items: A(3, (i) => ({ lineNo: i, productId: 'x' + i, productCode: 'P-' + i, productName: 'کالای نمونه ' + i, unit: 'box', quantity: 4 + i, listPrice: 1000, unitPrice: 900, lineTotal: 3600, discounts: [] })), history: [{ status: 'placed', actorEmail: rep(1), note: null, at: '2026-12-20T08:00:00Z' }], note: 'تحویل صبح', driverEmail: null, delivery: null }
  : /^\/returns\?/.test(p) ? A(5, (i) => ({ id: 'r' + i, number: 'RET-30' + i, ...cu(i), createdAt: '2026-12-22T08:00:00Z', items: [], total: 75000 * (i + 1), currency: 'IQD', status: ['requested', 'approved', 'rejected', 'cancelled', 'requested'][i], createdBy: 'u1', createdByEmail: rep(i) }))
  : undefined
// Reports, alerts, visit forms, wording and feedback. The totals are the sums of the rows, as the server does it.
const iqd = (total) => [{ currency: 'IQD', total }], pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null), sum = (rows, f) => rows.reduce((n, r) => n + f(r), 0)
const ratesOf = (c) => ({ visitCompletion: pct(c.visitsCompleted, c.visitsPlanned), visitFailure: pct(c.visitsFailed, c.visitsPlanned), delay: pct(c.delayedVisits, c.delayBase), orderDelivery: pct(c.ordersDelivered, c.ordersDelivered + c.ordersDeliveryFailed), followUpOverdue: pct(c.followUpsOverdue, c.followUpBase) })
const kpiCounts = (i, k = 1) => { const n = (x) => Math.round(x * k), o = n(6800000 - 1100000 * i), back = i % 2 ? 250000 : 0; return { visitsPlanned: n(40 - 5 * i), visitsCompleted: n(33 - 6 * i), visitsFailed: n(2 + i), delayBase: n(20 - 2 * i), delayedVisits: n(2 + 2 * i), newCustomers: n(4 - (i % 3)), approvedNewCustomers: n(3 - (i % 3)), orders: n(36 - 6 * i), ordersDelivered: n(20 - 4 * i), ordersDeliveryFailed: i % 2, orderTotals: [...iqd(o), ...(i ? [] : [{ currency: 'USD', total: 1840 }])], followUpBase: i === 3 ? 0 : 8, followUpsOverdue: i === 3 ? 0 : i, samples: 5 * i, paymentsConfirmed: iqd(n(3100000 - 500000 * i)), paymentsWaiting: i === 1 ? iqd(850000) : [], returnsApproved: i % 2, returnTotals: back ? iqd(back) : [], netSales: [...iqd(o - back), ...(i ? [] : [{ currency: 'USD', total: 1840 }])] } }
const addCounts = (all) => Object.fromEntries(Object.keys(all[0]).map((k) => [k, Array.isArray(all[0][k]) ? ['IQD', 'USD'].map((currency) => ({ currency, total: sum(all, (c) => sum(c[k].filter((m) => m.currency === currency), (m) => m.total)) })).filter((m) => m.total) : sum(all, (c) => c[k])]))
const kpiReport = (from, to, k) => { const users = A(5, (i) => { const counts = kpiCounts(i, k); return { userId: 'u' + i, email: rep(i), teamName: i < 3 ? 'تیم نمونه' : 'تیم دوم', counts, rates: ratesOf(counts) } }); const counts = addCounts(users.map((u) => u.counts))
  return { from, to, total: { userId: 'total', email: null, teamName: null, counts, rates: ratesOf(counts) }, users, alerts: [['followup_overdue', 'operational', 6, 4, 0, 0, 0], ['gps_mocked', 'security', 3, 2, 0, 1, 1], ['short_stay', 'security', 5, 5, 4, 1, 0]].map(([kind, category, total, handled, valid, suspicious, fraud]) => ({ kind, category, total, handled, valid, suspicious, fraud })) } }
const runsOf = (id) => A(4, (i) => ({ id: 'run' + i, reportId: id, trigger: i ? 'schedule' : 'manual', status: i === 2 ? 'failed' : 'ok', errorCode: null, from: `2026-12-${20 - 7 * (i % 3)}`.replace('-6', '-06'), to: `2026-12-${26 - 7 * (i % 3)}`, ranAt: `2026-12-${27 - 7 * (i % 3)}T05:00:00Z` }))
const reportData = (p) => {
  const q = new URL('http://x' + p).searchParams, from = q.get('from'), to = q.get('to'), days = { from, to }
  if (p.startsWith('/reports/kpis')) return kpiReport(from, to, from === to ? 0.4 : 1)
  if (p.startsWith('/reports/kpi-compare')) { const m = (month, k) => { const counts = kpiCounts(1, k); return { month, counts, rates: ratesOf(counts) } }; return { userId: 'u1', email: rep(1), month: '2026-12', current: m('2026-12', 1.2), previous: m('2026-11', 1), lastYear: m('2025-12', 0.6), trend: A(12, (i) => m(`2026-${String(i + 1).padStart(2, '0')}`, 0.7 + i * 0.045)) } }
  if (p.startsWith('/reports/sales')) { const rows = (q.get('by') === 'warehouse' ? ['انبار مرکزی', 'انبار شهر', 'انبار شمال'] : ['شهر نمونه', 'شهر دوم', 'شهر سوم', null]).map((name, i) => ({ id: name && 'p' + i, name, orders: 60 - 14 * i, ordersDelivered: 41 - 10 * i, orderTotals: [...iqd(11200000 - 2900000 * i), ...(i ? [] : [{ currency: 'USD', total: 1840 }])], returnsApproved: i === 1 ? 2 : 0, returnTotals: i === 1 ? iqd(500000) : [], netSales: [...iqd(11200000 - 2900000 * i - (i === 1 ? 500000 : 0)), ...(i ? [] : [{ currency: 'USD', total: 1840 }])] })); return { ...days, by: q.get('by'), rows, total: { id: null, name: null, ...addCounts(rows.map(({ id: _id, name: _name, ...r }) => r)) } } }
  if (p.startsWith('/reports/visits')) return { ...days, truncated: false, rows: A(8, (i) => ({ visitId: 'v' + i, date: '2026-12-2' + (7 - (i % 7)), arrivedAt: i === 5 ? null : `2026-12-2${7 - (i % 7)}T0${6 + (i % 3)}:15:00Z`, userId: 'u' + (i % 5), email: rep(i), teamName: 'تیم نمونه', customerId: 'c' + (i % 5), code: 'C-' + (i % 5), name: names[i % 5], type: 'Pharmacy', city: 'شهر نمونه', status: i === 5 ? 'Failed' : 'Completed', unplanned: i === 2, outcome: ['order_placed', 'products_presented', 'follow_up_needed', null][i % 4], note: ['مدیر داروخانه نمونه خواست و قرار شد هفتهٔ بعد سفارش بدهد.', null, 'Asked for the new price list'][i % 3] })) }
  if (p.startsWith('/reports/visit-counts')) return { ...days, customers: 5, completed: 45, failed: 6, truncated: false, rows: names.map((name, i) => ({ customerId: 'c' + i, code: 'C-' + i, name, type: 'Pharmacy', completed: 15 - 3 * i, failed: [0, 1, 2, 0, 3][i], visitors: 1 + (i % 3), lastVisit: i === 4 ? null : '2026-12-2' + (7 - i) })) }
  if (p.startsWith('/reports/visit-impact')) { const rows = A(5, (i) => ({ userId: 'u' + i, email: rep(i), teamName: null, completed: 33 - 6 * i, matured: i === 4 ? 0 : 24 - 5 * i, withOrder: i === 4 ? 0 : 15 - 4 * i })).map((r) => ({ ...r, rate: pct(r.withOrder, r.matured) })); const total = { userId: 'total', email: null, teamName: null, completed: sum(rows, (r) => r.completed), matured: sum(rows, (r) => r.matured), withOrder: sum(rows, (r) => r.withOrder) }; return { ...days, days: Number(q.get('days')), rows, total: { ...total, rate: pct(total.withOrder, total.matured) } } }
  if (p.startsWith('/reports/new-customers')) { const rows = ['2026-12-01', '2026-11-01'].flatMap((month) => A(3, (i) => ({ userId: 'u' + i, email: rep(i), teamName: null, month, total: 5 - i, approved: 4 - i, cooperates: 3 - i, notCooperates: 2, withLocation: 4 - i, byType: { Pharmacy: 3 - i, Doctor: 2 } }))); return { fromMonth: from, toMonth: to, rows, months: ['2026-12-01', '2026-11-01'].map((month) => { const of = rows.filter((r) => r.month === month), n = (k) => sum(of, (r) => r[k]); return { userId: 'total', email: null, teamName: null, month, total: n('total'), approved: n('approved'), cooperates: n('cooperates'), notCooperates: n('notCooperates'), withLocation: n('withLocation'), byType: { Pharmacy: 6, Doctor: 6 } } }) } }
  const saved = p.match(/^\/saved-reports\/([^/]+)\/(run|runs)(\/[^/?]+)?(\?|$)/)
  if (saved) return saved[2] === 'runs' && !saved[3] ? runsOf(saved[1]) : { run: runsOf(saved[1])[1], report: kpiReport('2026-12-13', '2026-12-19', 0.7) }
  if (p === '/saved-reports') return [['s1', 'گزارش هفتگی تیم', 'last_7_days', { frequency: 'weekly', weekday: 1, dayOfMonth: null, hour: 8, isActive: true, nextRunAt: '2027-01-04T05:00:00Z', lastRunAt: null }], ['s2', 'Monthly KPIs', 'last_month', { frequency: 'monthly', weekday: null, dayOfMonth: 1, hour: 7, isActive: false, nextRunAt: null, lastRunAt: null }], ['s3', 'داروخانه‌ها در آذر', 'fixed', null]].map(([id, name, range, schedule]) => ({ id, name, range, from: range === 'fixed' ? '2026-11-22' : null, to: range === 'fixed' ? '2026-12-21' : null, regionId: null, teamId: null, customerType: range === 'fixed' ? 'Pharmacy' : null, createdAt: '2026-12-01T06:00:00Z', schedule }))
  if (p === '/regions') return [{ id: 'r', name: 'منطقهٔ نمونه' }, { id: 'r2', name: 'منطقهٔ دوم' }]
  if (p === '/teams') return [{ id: 't', name: 'تیم نمونه', regionId: 'r' }, { id: 't2', name: 'تیم دوم', regionId: 'r2' }]
  if (p === '/alerts/count') return { new: 3 }
  if (p === '/settings/shift-alerts') return { shiftWindowHours: 4, stationaryMinutes: 30 }
  if (p.startsWith('/alerts?')) return [['followup_overdue', 'operational', 'warning', 'new', null, null], ['impossible_speed', 'security', 'critical', 'new', '600 km/h', { distanceM: 100000, seconds: 600, speedKmh: 600 }], ['visit_long_stay', 'operational', 'info', 'new', 'report_missing', { checkInAt: '2026-12-28T06:10:00Z', minutes: 95 }], ['gps_mocked', 'security', 'critical', 'seen', null, { points: 14 }], ['low_coverage', 'operational', 'warning', 'seen', '62%', { coverage: 62 }], ['new_device', 'security', 'info', 'handled', null, null], ['short_stay', 'security', 'warning', 'handled', null, { seconds: 40 }]]
    .map(([kind, category, severity, status, detail, evidence], i) => ({ id: 'a' + i, kind, category, severity, status, detail, evidence: evidence && JSON.stringify(evidence), subjectEmail: rep(i), customerCode: i % 2 ? null : 'C-' + (i % 5), customerName: i % 2 ? null : names[i % 5], occurredAt: `2026-12-28T0${8 - i}:20:00Z`, handledByEmail: status === 'handled' ? 'manager@example.com' : null, handledNote: status === 'handled' ? 'با کاربر تماس گرفته شد' : null, handledOutcome: kind === 'short_stay' ? 'valid' : null }))
    .filter((a) => (!q.get('category') || a.category === q.get('category')) && (!q.get('status') || a.status === q.get('status')))
  if (p.startsWith('/form-fields')) return [['competitor_present', 'yes_no', 'pharmacy', 'آیا محصول رقیب هست؟', [], true, true], ['shelf_place', 'choice', 'pharmacy', 'جای محصول در قفسه', ['جلوی دید', 'وسط', 'پشت'], false, true], ['patients_per_day', 'number', 'doctor', 'تعداد بیمار در روز', [], false, true], ['next_visit', 'date', 'all', 'تاریخ ویزیت بعدی', [], true, true], ['old_note', 'text', 'other', 'یادداشت قدیمی', [], false, false]]
    .map(([key, type, appliesTo, labelFa, options, isRequired, isActive], i) => ({ id: 'ff' + i, key, type, appliesTo, labelEn: null, labelCkb: null, labelAr: null, labelFa, options, isRequired, sortOrder: i, isActive })).filter((f) => f.isActive || q.get('includeInactive'))
  if (p === '/company/wording') return { texts: { 'web.tab.customers': { fa: 'طرف‌های حساب' }, 'web.tab.samples': { fa: 'اشانتیون‌ها', en: 'Giveaways' } } }
  if (p.startsWith('/feedback?')) return q.get('before') ? [] : ['new', 'new', 'in_review', 'done', 'done'].map((status, i) => ({ id: 'fb' + i, kind: ['complaint', 'suggestion', 'note'][i % 3], body: ['راننده دیر می‌رسد و مشتری منتظر می‌ماند.\nسه بار در این هفته تکرار شد.', 'لطفاً دکمهٔ جستجوی مشتری را بزرگ‌تر کنید تا در ماشین هم راحت پیدا شود.', 'The customer asked for a printed price list.', 'کارت ویزیت تمام شده است.', 'پیشنهاد: بستهٔ کوچک‌تر برای محصول نمونه.'][i], status, createdAt: `2026-12-2${7 - i}T09:30:00Z`, updatedAt: `2026-12-2${7 - i}T09:30:00Z`, userId: 'u' + i, userEmail: rep(i), customerId: i % 2 ? null : 'c' + i, customerCode: i % 2 ? null : 'C-' + i, customerName: i % 2 ? null : names[i], photoIds: i ? [] : ['ph1', 'ph2'], replies: i === 0 || i > 1 ? [{ id: 'rp' + i, userId: 'm', userEmail: 'manager@example.com', body: 'ممنون، با انبار هماهنگ می‌کنیم.', createdAt: '2026-12-28T06:00:00Z' }] : [] }))
    .filter((f) => (!q.get('status') || f.status === q.get('status')) && (!q.get('kind') || f.kind === q.get('kind')) && (!q.get('userId') || f.userId === q.get('userId')))
  if (/^\/feedback\/[^/]+\/photos\//.test(p)) return '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#9fb8ad"/><circle cx="160" cy="120" r="60" fill="#dfeae5"/></svg>'
  return undefined
}
const data = (p) => reportData(p) ?? rest(p) ?? custData(p) ?? data0(p)
const data0 = (p) => p === '/me' ? { id: 'm', email: 'manager@example.com', roles: ['SalesManager'], permissions: perms }
  : p.startsWith('/auth/') ? { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresAt: '', refreshExpiresAt: '' }
  : p.startsWith('/company-config') ? { tenantCode: 'DEMO', name: 'DEMO', industry: 'pharma', hiddenModules: [], texts: {} }
  : /^\/orders(\?|$)/.test(p) ? orders : /^\/payments(\?|$)/.test(p) ? payments : /^\/customers\?/.test(p) ? customers
  : p.startsWith('/reports/daily-cash') ? [22, 23, 24, 25, 26, 27, 28].flatMap((d, i) => [{ day: '2026-12-' + d, currency: 'IQD', cashSales: [5, 7, 6, 9, 8, 11, 12][i] * 1e6, creditSales: [6, 7, 7, 9, 9, 10, 9.5][i] * 1e6, received: [7, 10, 9, 13, 14, 16, 18][i] * 1e6, paidOut: 0 }, { day: '2026-12-' + d, currency: 'USD', cashSales: 100 * i, creditSales: 50, received: 80 * i, paidOut: 0 }])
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
  await page.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.pathname === '/' || u.pathname.startsWith('/assets') || /\.(svg|png|ico|woff2)$/.test(u.pathname)) return r.continue(); const d = data(u.pathname + u.search); return typeof d === 'string' ? r.fulfill({ body: d, contentType: d.startsWith('<svg') ? 'image/svg+xml' : 'text/csv; charset=utf-8' }) : r.fulfill({ json: d }) })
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
