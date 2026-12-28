// Made-up data for the pages of docs/PLANNED-FEATURES.md, used by mock-panel.cjs. Never put real company data here.
const names = ['داروخانهٔ نمونه ۱', 'داروخانهٔ نمونه ۲', 'فروشگاه نمونه ۳', 'داروخانهٔ نمونه ۴', 'فروشگاه نمونه ۵']
const A = (n, f) => Array.from({ length: n }, (_, i) => f(i)), iqd = (total) => [{ currency: 'IQD', total }]
const customer = (i) => ({ customerId: 'c' + i, customerCode: 'C-' + i, customerName: names[i % 5] })
const line = (i) => ({ lineNo: i + 1, productId: 'x' + i, productCode: 'P-' + i, productName: ['محلول نمونه 1L', 'Vitamin D3 Sample', 'کالای نمونه ۳', 'کرم نمونه 50g'][i % 4], unit: 'box', quantity: 10 * (i + 1), bonus: i === 1 ? 2 : 0, batchNumber: 'B-10' + i, expiryDate: '2027-08-01', listPrice: 12500, unitPrice: 12500, lineTotal: 125000 * (i + 1), preparedQuantity: 10 * (i + 1), deliveredQuantity: 10 * (i + 1), discounts: [] })
const order = (i) => ({ id: 'o' + i, number: 'ORD-100' + i, ...customer(i), warehouseName: 'انبار نمونه', grossTotal: 1250000, discountPercent: 4, total: 1200000, currency: 'IQD', status: ['on_the_way', 'delivered', 'preparing', 'cancelled', 'delivered'][i], createdAt: `2026-12-2${i}T08:00:00Z`, finalizedAt: i === 2 ? null : `2026-12-2${i}T10:00:00Z`, invoiceNumber: i === 2 ? null : 410 + i, invoiceYear: 2026, paidAmount: 500000, balance: 700000, createdByEmail: 'rep1@example.com', driverEmail: 'driver@example.com', note: 'تحویل صبح', items: A(4, line), history: [], delivery: { address: 'خیابان نمونه، کنار پل', phone: '0750 000 0000', latitude: 36.19, longitude: 44.01, receiverName: 'شخص نمونه', deliveryNote: null } })
const rate = (i) => ({ id: 9 - i, date: `2026-12-${28 - 5 * i}`, rate: 1500 + 2.5 * i, note: i === 1 ? 'یادداشت نمونه' : null, createdBy: 'finance@example.com', createdAt: '2026-12-28T08:00:00Z' })

/** What the planned pages read and no other page does, or in more detail. */
function planned(p) {
  const one = p.match(/^\/(orders|deliveries)\/o(\d)$/)
  if (one) return order(Number(one[2]))
  if (p.startsWith('/deliveries')) return [order(0), order(1)]
  if (p === '/marketing/status') return { whatsAppApi: true }
  if (p === '/accounting/settings') return { company: { legalName: 'شرکت نمونه', phone: '0750 000 0000', city: 'شهر نمونه', address: null, taxNumber: null, baseCurrency: 'IQD' }, postingEnabled: false, startDate: null, taxEnabled: false, currentRate: rate(0), years: [2026] }
  if (p.startsWith('/accounting/exchange-rates?')) return A(4, rate)
  if (p.startsWith('/accounting/periods')) return p.endsWith('2026') ? A(12, (i) => ({ id: 'm' + i, year: 2026, month: i + 1, startsOn: `2026-${String(i + 1).padStart(2, '0')}-01`, endsOn: `2026-${String(i + 1).padStart(2, '0')}-${new Date(2026, i + 1, 0).getDate()}`, status: i < 10 ? 'closed' : 'open' })) : []
  if (p === '/accounting/money-accounts') return [['till', 'cash', 'صندوق دینار', null, null, 'IQD', '1101', 18750000], ['usd', 'cash', 'صندوق دلار', null, null, 'USD', '1102', 4200], ['bank', 'bank', 'حساب جاری', 'بانک نمونه', 'IQ00 SAMPLE 0001', 'IQD', '1151', -250000]].map(([id, kind, name, institution, accountNumber, currency, glCode, balance]) => ({ id, kind, name, institution, accountNumber, currency, glAccountId: glCode, glCode, isActive: true, balance, baseBalance: balance }))
  if (p === '/accounting/money-defaults') return [{ method: 'cash', currency: 'IQD', accountId: 'till' }, { method: 'cash', currency: 'USD', accountId: 'usd' }]
  if (p.startsWith('/accounting/money-transfers')) return A(3, (i) => ({ id: 't' + i, seq: 9 - i, number: `TR-2026-0000${3 - i}`, date: `2026-12-${26 - i}`, fromName: i ? 'صندوق دینار' : 'صندوق دلار', fromCurrency: i ? 'IQD' : 'USD', amountOut: i ? 5000000 : 1000, toName: i ? 'حساب جاری' : 'صندوق دینار', toCurrency: 'IQD', amountIn: i ? 5000000 : 1505000, note: i ? 'واریز به بانک' : 'فروش دلار', entryId: 'j1', entryNumber: 'JV-2026-00012', createdBy: 'finance@life.example', reversesId: i === 1 ? 't2' : null, reversedById: i === 2 ? 't1' : null }))
  if (p.startsWith('/accounting/period-events')) return p.endsWith('2026') ? [{ id: 3, year: 2026, month: 10, action: 'closed', reason: 'صندوق و بانک با دفتر برابر است', actor: 'finance@life.example', at: '2026-11-05T09:10:00Z' }, { id: 2, year: 2026, month: 10, action: 'reopened', reason: 'فاکتور برق دیر رسید', actor: 'finance@life.example', at: '2026-11-04T07:30:00Z' }] : []
  if (p === '/accounting/accounts') return glAccounts
  if (p.startsWith('/accounting/ledger')) return { account: glAccounts.find((a) => a.id === '6200') ?? glAccounts[0], opening: 1500000, debit: 2265000, credit: 755000, closing: 3010000, rows: A(4, (i) => ({ lineId: i + 1, entryId: 'j' + i, number: `JV-2026-0001${i}`, kind: 'manual', date: `2026-12-${10 + i}`, description: 'اجارهٔ دفتر', note: null, accountCode: '6200', accountName: null, accountSystemKey: 'rent', debit: i === 2 ? 0 : 755000, credit: i === 2 ? 755000 : 0, currency: 'USD', amount: 500, balance: [2255000, 3010000, 2255000, 3010000][i] })) }
  if (p.startsWith('/reports/trial-balance')) return { from: '2026-01-01', to: '2026-12-28', rows: [['1101', null, 'صندوق دینار', 500000, 0, 1510000], ['3100', 'capital', null, -2000000, 0, 0], ['6200', 'rent', null, 1500000, 2265000, 755000]].map(([code, systemKey, name, opening, debit, credit]) => ({ accountId: code, code, name, systemKey, type: 'asset', opening, debit, credit, closing: opening + debit - credit })), totals: { openingDebit: 2000000, openingCredit: 2000000, debit: 2265000, credit: 2265000, closingDebit: 3010000, closingCredit: 3010000 } }
  if (p.startsWith('/accounting/exchange-rates/on')) return { date: p.slice(-10), rate: 1510 }
  if (p === '/accounting/journal-drafts') return [{ id: 'jd', date: '2026-12-27', description: 'حقوق ماه دسامبر', reference: null, lines: [{ accountId: '6100', currency: 'IQD', debit: 4500000, credit: 0, note: null }, { accountId: '1102', currency: 'USD', debit: 0, credit: 1000, note: 'بخش دلاری' }], version: 1, createdBy: 'finance@example.com', updatedAt: '2026-12-27T08:00:00Z' }]
  if (/^\/accounting\/journals\?/.test(p)) return A(8, journal)
  if (/^\/accounting\/journals\/j\d/.test(p)) return { entry: journal(Number(p.slice(-1))), lines: [['6200', 'rent', null, 755000, 0, 'USD', 500, 1510], ['1101', null, 'صندوق دینار', 0, 755000, 'IQD', 755000, 1]].map(([accountCode, accountSystemKey, accountName, debit, credit, currency, amount, rate], i) => ({ lineNo: i + 1, accountId: accountCode, accountCode, accountName, accountSystemKey, debit, credit, currency, amount, rate, note: null })) }
  if (p === '/settings/shift-alerts') return { shiftWindowHours: 4, stationaryMinutes: 30 }
  if (p.startsWith('/audit-logs')) return A(8, (i) => ({ id: 'e' + i, actorId: 'u' + i, actorEmail: `rep${i % 5}@example.com`, action: ['payment.confirmed', 'order.placed', 'customer.approved', 'return.approved'][i % 4], entityId: 'x' + i, occurredAt: `2026-12-28T0${8 - i}:20:00Z` }))
  if (/^\/customers\/[^/]+\/statement/.test(p)) return { customerId: 'c0', lines: [['invoice', 1200000], ['payment', -500000], ['return_credit', -75000], ['invoice', 640000], ['payment', -15000]].reduce((all, [kind, amount], i) => [...all, { at: `2026-12-${10 + 3 * i}T08:00:00Z`, currency: 'IQD', kind, amount, running: (all.at(-1)?.running ?? 0) + amount, orderId: null, paymentId: null, note: i ? null : 'ORD-1000' }], []) }
  if (p.startsWith('/returns?') && p.includes('status=approved')) return A(3, (i) => ({ id: 'r' + i, number: 'RET-30' + i, orderNumber: 'ORD-100' + i, ...customer(i), warehouseName: 'انبار نمونه', createdAt: '2026-12-22T08:00:00Z', decidedAt: '2026-12-23T08:00:00Z', items: A(2, (j) => ({ ...line(j), reason: j ? 'expired' : 'damaged', decision: 'approved' })), total: 375000, currency: 'IQD', status: 'approved', note: null, createdBy: 'u1', createdByEmail: 'rep1@example.com' }))
  const from = p.match(/^\/reports\/daily-cash\?from=(\d{4}-\d\d)-01/)
  if (from && from[1] < '2026-12') return A(6, (i) => ({ day: `2026-${String(7 + i).padStart(2, '0')}-15`, currency: 'IQD', cashSales: 0, creditSales: 0, received: [42, 51, 47, 63, 58, 87][i] * 1e6, paidOut: [2, 3, 1.5, 4, 2, 3][i] * 1e6 }))
  return undefined
}

const glAccounts = [
  ['1000', 'assets', 'asset', '', 1], ['1100', 'cash', 'asset', '1000', 1], ['1101', 'صندوق دینار', 'asset', '1100', 0, 'IQD'], ['1102', 'صندوق دلار', 'asset', '1100', 0, 'USD'], ['1150', 'bank', 'asset', '1000', 1], ['1190', 'cash_with_reps', 'asset', '1000'],
  ['1200', 'receivable', 'asset', '1000'], ['1300', 'inventory', 'asset', '1000'], ['2000', 'liabilities', 'liability', '', 1], ['2100', 'payable', 'liability', '2000'], ['3000', 'equity', 'equity', '', 1], ['3100', 'capital', 'equity', '3000'],
  ['4000', 'income', 'income', '', 1], ['4100', 'sales', 'income', '4000'], ['6000', 'expenses', 'expense', '', 1], ['6100', 'salaries', 'expense', '6000'], ['6200', 'rent', 'expense', '6000'], ['6300', 'transport', 'expense', '6000'],
].map(([code, name, type, parent, group, currency]) => { const key = /^[a-z_]+$/.test(name); return { id: code, code, name: key ? null : name, systemKey: key ? name : null, type, parentId: parent || null, isGroup: !!group, currency: currency ?? null, manualPosting: !['1190', '1200', '1300', '2100'].includes(code), isActive: true } })
const journal = (i) => ({ id: 'j' + i, seq: 90 - i, number: `JV-2026-000${18 - i}`, kind: i === 1 ? 'reversal' : 'manual', date: `2026-12-${27 - i}`, description: ['اجارهٔ دفتر', 'مبلغ اشتباه بود', 'سوخت ماشین‌ها', 'تبلیغات'][i % 4], reference: i === 1 ? 'JV-2026-00012' : i % 3 ? null : 'R-' + (40 + i), total: 755000, createdBy: 'finance@example.com', createdAt: '2026-12-27T08:00:00Z', reversesId: i === 1 ? 'j6' : null, reversesNumber: i === 1 ? 'JV-2026-00012' : null, reversedById: i === 6 ? 'j1' : null, reversedByNumber: i === 6 ? 'JV-2026-00017' : null })

/** Answers used only when mock-panel.cjs has none of its own. */
function reports(p) {
  const counts = (k) => ({ visitsPlanned: 40, visitsCompleted: Math.round(33 * k), visitsFailed: 2, delayBase: 20, delayedVisits: 2, newCustomers: 4, approvedNewCustomers: 3, orders: Math.round(36 * k), ordersDelivered: 20, ordersDeliveryFailed: 1, orderTotals: iqd(6800000 * k), followUpBase: 8, followUpsOverdue: 1, netSales: iqd(6500000 * k), paymentsConfirmed: iqd(3100000 * k), returnTotals: iqd(300000 * k) })
  const month = (name, k) => ({ month: name, counts: counts(k), rates: { visitCompletion: 82, visitFailure: 5, delay: 10, orderDelivery: 95, followUpOverdue: 12 } })
  if (p === '/regions') return [{ id: 'r', name: 'منطقهٔ نمونه' }, { id: 'r2', name: 'منطقهٔ دوم' }]
  if (p.startsWith('/reports/kpi-compare')) return { userId: 'm', email: 'manager@example.com', month: '2026-12', current: month('2026-12', 1.2), previous: month('2026-11', 1), lastYear: month('2025-12', 0.6), trend: A(12, (i) => month(`2026-${String(i + 1).padStart(2, '0')}`, 0.7 + i * 0.045)) }
  if (p.startsWith('/reports/sales')) {
    const k = p.includes('to=2026-12-28') ? 1 : 0.8
    const row = (id, name, i) => ({ id, name, orders: 60 - 14 * i, ordersDelivered: 41 - 10 * i, orderTotals: iqd((11200000 - 2900000 * i) * k), returnsApproved: 0, returnTotals: [], netSales: iqd((11200000 - 2900000 * i) * k) })
    return { from: '', to: '', by: 'province', rows: ['استان نمونه', 'استان دوم', 'استان سوم', null].map((name, i) => row(name && 'p' + i, name, i)), total: { ...row(null, null, 0), orders: 156, ordersDelivered: 104, orderTotals: iqd(27400000 * k), netSales: iqd(27400000 * k) } }
  }
  if (p === '/saved-reports') return [{ id: 's1', name: 'گزارش هفتگی تیم', range: 'last_7_days', from: null, to: null, regionId: null, teamId: null, customerType: null, createdAt: '2026-12-01T06:00:00Z', schedule: null }]
  return undefined
}
module.exports = { planned, reports }
