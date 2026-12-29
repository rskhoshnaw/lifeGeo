// A day of the field team against a TEST copy of the API (plan step 5.70), with no dependencies:
//   node scripts/perf/scenario.mjs --url http://127.0.0.1:5080 --visitors 50 --minutes 5 --speed 1 [--pid <api process id>] [--max-p95-ms 800] [--max-error-rate 0.01]
// Needs the data of scripts/perf/seed-load.sql and the same signing key as the API (--key, --issuer, --audience; the defaults match scripts/perf/README.md).
// Every visitor: starts a shift, sends position batches with the phone's health, polls the unread count, reads the plan, and goes through visits (on the way, arrive, start, report, complete at the customer's
// place) and places orders (no warehouse in the request: the server finds the warehouse of the customer's city). Three managers watch the live map, the plan, orders and KPIs.
// --work 3: three people finish every order that comes in (invoice, prepare, hand over, deliver, take the money), and the finance manager buys goods. --books 1: the accounting is started first, so all of
// that also writes journal entries (plan step 5.169). Both need scripts/perf/seed-books.sql; compare a run with --work 3 to one with --work 3 --books 1.
// --speed 6 makes every interval six times shorter, i.e. six times the load of real life. Prints latency per route, status counts and the API's CPU and memory.
import { createHmac, randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, a, i, all) => (a.startsWith('--') ? [...pairs, [a.slice(2), all[i + 1]?.startsWith('--') ? 'true' : (all[i + 1] ?? 'true')]] : pairs), []))
const base = args.url ?? 'http://127.0.0.1:5080'
const visitors = Number(args.visitors ?? 50)
const minutes = Number(args.minutes ?? 5)
const speed = Number(args.speed ?? 1)
const key = args.key ?? 'load-test-signing-key-at-least-32-bytes-long-000'
const issuer = args.issuer ?? 'load'
const audience = args.audience ?? 'load'
const maxP95 = args['max-p95-ms'] === undefined ? Infinity : Number(args['max-p95-ms'])
const maxErrorRate = args['max-error-rate'] === undefined ? 1 : Number(args['max-error-rate'])
const work = Number(args.work ?? 0)
const books = args.books === '1'
const endAt = Date.now() + minutes * 60_000

export const lid = (kind, n) => `00000000-0000-4000-${String(kind).padStart(4, '0')}-${n.toString(16).padStart(12, '0')}`
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')
function token(userId, familyId, deviceId) {
  const now = Math.floor(Date.now() / 1000)
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({ sub: userId, tenant_id: lid(1, 1), session_family: familyId, device_id: deviceId, jti: randomUUID(), iss: issuer, aud: audience, nbf: now - 5, exp: now + 14 * 60 })
  return `${head}.${body}.${createHmac('sha256', key).update(`${head}.${body}`).digest('base64url')}`
}
// the place of customer n, as the seed made it
const place = (n) => ({ lon: 44.0 + ((n * 7919) % 1000) / 10000, lat: 36.15 + ((n * 104729) % 1000) / 10000 })

const stats = new Map()   // route -> { latencies, statuses }
async function call(route, method, path, auth, body, extraHeaders = {}) {
  const begin = performance.now()
  let status = 'network_error'
  let json = null
  try {
    const response = await fetch(base + path, { method, headers: { Authorization: `Bearer ${auth()}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders }, body: body ? JSON.stringify(body) : undefined })
    status = String(response.status)
    const text = await response.text()
    try { json = text ? JSON.parse(text) : null } catch { json = null }
  } catch { /* counted as a network error */ }
  const entry = stats.get(route) ?? { latencies: [], statuses: new Map() }
  entry.latencies.push(performance.now() - begin)
  entry.statuses.set(status, (entry.statuses.get(status) ?? 0) + 1)
  stats.set(route, entry)
  return { status: Number(status) || 0, json }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms / speed))
const today = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10)   // Iraq day
const fix = (n) => { const p = place(n); return { latitude: p.lat, longitude: p.lon, accuracyMeters: 8, capturedAt: new Date().toISOString(), isMocked: false } }

async function visitor(index) {
  const userId = lid(3, index), familyId = lid(5, index + 3), deviceId = lid(4, index + 3)
  const auth = () => token(userId, familyId, deviceId)
  await sleep(Math.random() * 60_000)   // people do not all start in the same second
  const shift = await call('POST /shifts', 'POST', '/shifts', auth)
  const shiftId = shift.json?.id
  if (!shiftId) return
  let customerNo = (index - 1) * 12 + 1
  const lastCustomer = index * 12
  let nextVisit = Date.now() + (60_000 + Math.random() * 120_000) / speed
  let nextOrderAfterVisit = 0
  let tick = 0
  while (Date.now() < endAt) {
    tick++
    const p = place(customerNo)
    // a position every 30 s, sent in one batch every minute, with the health of the phone
    if (tick % 2 === 0) {
      const points = [0, 1].map((k) => ({ clientPointId: randomUUID(), latitude: p.lat + k * 1e-4, longitude: p.lon, accuracyMeters: 12, capturedAt: new Date(Date.now() - (1 - k) * 30_000).toISOString(), isMocked: false }))
      await call('POST /shifts/{id}/points', 'POST', `/shifts/${shiftId}/points`, auth, { points, health: { appVersion: '1.0.0', platform: 'android', locationPermission: 'always', preciseLocation: true, locationServices: true, notifications: true, batteryExempt: true, batteryPercent: 70 } })
      await call('GET /notifications/unread-count', 'GET', '/notifications/unread-count', auth)
    }
    if (tick % 4 === 0) {
      await call('GET /visits (own day)', 'GET', `/visits?scheduleDate=${today}`, auth)
      await call('GET /shifts/current', 'GET', '/shifts/current', auth)
    }
    // a visit about every 3 minutes: start, report, complete at the customer's place; an order after some of them
    if (Date.now() >= nextVisit && customerNo <= lastCustomer) {
      const visitId = lid(11, customerNo)
      await call('POST /visits/{id}/en-route', 'POST', `/visits/${visitId}/en-route`, auth)
      await call('POST /visits/{id}/arrive', 'POST', `/visits/${visitId}/arrive`, auth)
      const started = await call('POST /visits/{id}/start', 'POST', `/visits/${visitId}/start`, auth, fix(customerNo), { 'Idempotency-Key': randomUUID() })
      if (started.status >= 200 && started.status < 300) {
        await sleep(20_000)
        await call('PUT /visits/{id}/report', 'PUT', `/visits/${visitId}/report`, auth, { outcome: 'products_presented', note: 'Load test visit report' })
        await call('POST /visits/{id}/complete', 'POST', `/visits/${visitId}/complete`, auth, fix(customerNo), { 'Idempotency-Key': randomUUID() })
      }
      if (Math.random() < 0.5) {
        const items = [...new Set(Array.from({ length: 3 }, () => 1 + Math.floor(Math.random() * 40)))].map((n) => ({ productId: lid(13, n), quantity: 1 + Math.floor(Math.random() * 5) }))
        await call('POST /orders', 'POST', '/orders', auth, { customerId: lid(10, customerNo), visitId, clientRef: randomUUID(), items })
      }
      customerNo++
      nextVisit = Date.now() + (150_000 + Math.random() * 60_000) / speed
    }
    await sleep(30_000)
  }
  await call('POST /shifts/{id}/end', 'POST', `/shifts/${shiftId}/end`, auth)
}

async function manager(index) {
  const auth = () => token(lid(2, index), lid(5, index), lid(4, index))
  await sleep(Math.random() * 10_000)
  let tick = 0
  while (Date.now() < endAt) {
    tick++
    await call('GET /live-map', 'GET', '/live-map', auth)
    if (tick % 2 === 0) {
      await call('GET /visit-plan (manager)', 'GET', `/visit-plan?scheduleDate=${today}`, auth)
      await call('GET /orders', 'GET', '/orders?limit=50', auth)
    }
    if (tick % 6 === 0) await call('GET /reports/kpis', 'GET', `/reports/kpis?from=${today}&to=${today}`, auth)
    await sleep(30_000)
  }
}

// The office of the company (seed-books.sql): 4 finance, 5 central warehouse, 6 driver; manager 1 is the sales manager.
const person = (n) => () => token(lid(2, n), lid(5, n > 3 ? 100_000 + n : n), lid(4, n > 3 ? 100_000 + n : n))
const [seller, finance, keeper, driver] = [person(1), person(4), person(5), person(6)]
const box = lid(14, 1)
async function must(route, ...rest) { const answer = await call(route, ...rest); if (answer.status >= 300 || answer.status === 0) throw new Error(`${route}: ${answer.status} ${JSON.stringify(answer.json)}`); return answer.json }
async function startBooks() {
  await must('setup', 'POST', '/accounting/exchange-rates', finance, { date: today, rate: 1500 })
  await must('setup', 'POST', '/accounting/fiscal-years', finance, { year: Number(today.slice(0, 4)) })
  await must('setup', 'POST', '/accounting/money-accounts', finance, { id: box, kind: 'cash', name: 'Box', currency: 'IQD' })
  await must('setup', 'PUT', '/accounting/money-defaults', finance, { method: 'cash', currency: 'IQD', accountId: box })
  await must('setup', 'POST', '/product-costs', finance, { dryRun: false, currency: 'IQD', note: 'Load', rows: Array.from({ length: 40 }, (_, i) => ({ code: `P-${i + 1}`, cost: 500 })) })
  await must('setup', 'POST', '/suppliers', finance, { id: lid(15, 1), name: 'Supplier', currency: 'IQD', paymentDays: 30 })
  if (books) await must('setup', 'POST', '/accounting/opening/start', finance, { money: [{ accountId: box, balance: 100_000_000 }] })
}
const taken = new Set()
let finished = 0
async function worker() {
  while (Date.now() < endAt) {
    const list = (await call('GET /orders?status=placed', 'GET', '/orders?status=placed&limit=100', seller)).json ?? []
    const next = list.filter((o) => !taken.has(o.id)).at(-1)
    if (!next) { await new Promise((r) => setTimeout(r, 300)); continue }
    taken.add(next.id)
    const order = (await call('GET /orders/{id}', 'GET', `/orders/${next.id}`, seller)).json
    if (!order) continue
    const lines = order.items.map((i) => ({ lineNo: i.lineNo, quantity: i.quantity }))
    const steps = [
      ['POST /orders/{id}/finalize', `/orders/${order.id}/finalize`, seller, { discountPercent: 0, lines: order.items.map((i) => ({ lineNo: i.lineNo, bonus: 0, batchNumber: 'L1', expiryDate: `${Number(today.slice(0, 4)) + 2}-01-01` })) }],
      ['POST /warehouse/orders/{id}/start', `/warehouse/orders/${order.id}/start`, keeper, {}],
      ['POST /warehouse/orders/{id}/ready', `/warehouse/orders/${order.id}/ready`, keeper, { lines }],
      ['POST /warehouse/orders/{id}/handover', `/warehouse/orders/${order.id}/handover`, keeper, { driverId: lid(2, 6), approveUnbatched: true }],
      ['POST /deliveries/{id}/pickup', `/deliveries/${order.id}/pickup`, driver, {}],
      ['POST /deliveries/{id}/depart', `/deliveries/${order.id}/depart`, driver, {}],
      ['POST /deliveries/{id}/deliver', `/deliveries/${order.id}/deliver`, driver, { receiverName: 'Ali', lines }],
      ['POST /payments', '/payments', finance, { customerId: order.customerId, orderId: order.id, method: 'cash', currency: 'IQD', amount: order.total, clientRef: randomUUID() }],
    ]
    let ok = true
    for (const [route, path, auth, body] of steps) if (ok) { const { status, json } = await call(route, 'POST', path, auth, body); ok = status >= 200 && status < 300; if (!ok) console.error(route, status, JSON.stringify(json)) }
    if (ok) finished++
  }
}
// A purchase of 40 kinds of goods: order, receipt, bill and its payment.
async function buyer() {
  for (let n = 1; Date.now() < endAt; n++) {
    const [order, receipt, bill, paid] = [1, 2, 3, 4].map(() => randomUUID())
    try {
      await must('PUT /purchase-orders', 'PUT', '/purchase-orders', finance, { id: order, supplierId: lid(15, 1), warehouseId: lid(12, 1), currency: 'IQD', date: today, items: Array.from({ length: 40 }, (_, i) => ({ productId: lid(13, i + 1), quantity: 100, unitPrice: 510 })) })
      for (const status of ['submitted', 'approved']) await must('POST /purchase-orders/{id}/status', 'POST', `/purchase-orders/${order}/status`, finance, { status, version: 1 })
      const items = (await must('GET /purchase-orders/{id}', 'GET', `/purchase-orders/${order}`, keeper)).items
      await must('POST /goods-receipts', 'POST', '/goods-receipts', keeper, { id: receipt, orderId: order, date: today, deliveryNote: `DN-${n}`, items: items.map((i) => ({ orderItemId: i.id, quantity: 100, damaged: 0 })) })
      const received = (await must('GET /goods-receipts/{id}', 'GET', `/goods-receipts/${receipt}`, finance)).items
      await must('POST /supplier-bills', 'POST', '/supplier-bills', finance, { id: bill, supplierId: lid(15, 1), supplierNumber: `INV-${n}`, date: today, currency: 'IQD', items: received.map((i) => ({ receiptItemId: i.id, quantity: 100, unitPrice: 510 })), costs: [] })
      await must('POST /supplier-payments', 'POST', '/supplier-payments', finance, { id: paid, supplierId: lid(15, 1), billId: bill, accountId: box, amount: 100_000, settledCurrency: 'IQD', date: today })
      await must('POST /supplier-payments/{id}/decision', 'POST', `/supplier-payments/${paid}/decision`, finance, { status: 'approved' })
    } catch (e) { console.error(String(e)); return }
    await sleep(60_000)
  }
}

// CPU and memory of the API process, every 5 seconds (needs --pid)
const samples = []
let sampler = null
if (args.pid) sampler = setInterval(() => { try { const [cpu, rss] = execSync(`ps -o %cpu=,rss= -p ${args.pid}`).toString().trim().split(/\s+/).map(Number); samples.push({ cpu, rssMb: rss / 1024 }) } catch { /* process gone */ } }, 5000)

if (work || books) await startBooks()
stats.clear()
const started = performance.now()
await Promise.all([...Array.from({ length: work }, worker), ...(work ? [buyer()] : []), ...Array.from({ length: visitors }, (_, i) => visitor(i + 1)), ...Array.from({ length: 3 }, (_, i) => manager(i + 1))])
if (sampler) clearInterval(sampler)
const seconds = (performance.now() - started) / 1000

export function percentile(sorted, p) { return sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] }
let failures = 0, total = 0, worstP95 = 0
const rows = []
for (const [route, { latencies, statuses }] of [...stats].sort((a, b) => a[0].localeCompare(b[0]))) {
  const sorted = [...latencies].sort((a, b) => a - b)
  const bad = [...statuses].filter(([s]) => s === 'network_error' || Number(s) >= 500).reduce((n, [, c]) => n + c, 0)
  failures += bad; total += latencies.length
  const p95 = percentile(sorted, 95); worstP95 = Math.max(worstP95, p95)
  rows.push({ route, n: latencies.length, p50: +percentile(sorted, 50).toFixed(1), p95: +p95.toFixed(1), p99: +percentile(sorted, 99).toFixed(1), max: +(sorted.at(-1) ?? 0).toFixed(1), statuses: Object.fromEntries(statuses) })
}
console.table(rows.map(({ statuses, ...r }) => ({ ...r, statuses: JSON.stringify(statuses) })))
const cpu = samples.map((s) => s.cpu), rss = samples.map((s) => s.rssMb)
if (work) {
  // The reports of the office, once, after the work; with the books also: do they agree with the lists of the program?
  const day = `from=${today}&to=${today}`
  for (const path of ['/orders/counts', '/orders?q=C-1&limit=50', '/reports/receivables-ageing', ...(books ? [`/reports/profit-loss?${day}`, `/reports/profitability?${day}&by=product`, `/reports/balance-sheet?day=${today}`, '/accounting/integrity'] : [])]) {
    const begin = performance.now()
    const { status, json } = await call(`after: ${path}`, 'GET', path, finance)
    console.log(`${path}: ${status}, ${(performance.now() - begin).toFixed(0)} ms${path.endsWith('integrity') ? `, agrees: ${json?.agrees}` : ''}`)
  }
}
console.log(JSON.stringify({ ordersFinished: finished, visitors, minutes, speed, seconds: +seconds.toFixed(0), requests: total, requestsPerSecond: +(total / seconds).toFixed(1), serverErrors: failures, errorRate: +(failures / Math.max(1, total)).toFixed(4),
  apiCpuPercent: samples.length ? { avg: +(cpu.reduce((a, b) => a + b, 0) / cpu.length).toFixed(1), max: Math.max(...cpu) } : 'use --pid', apiMemoryMb: samples.length ? { max: +Math.max(...rss).toFixed(0) } : 'use --pid' }, null, 2))
if (worstP95 > maxP95 || failures / Math.max(1, total) > maxErrorRate) { console.error(`Limit broken: worst p95 ${worstP95.toFixed(1)} ms (max ${maxP95}), error rate ${(failures / Math.max(1, total)).toFixed(4)} (max ${maxErrorRate})`); process.exit(1) }
