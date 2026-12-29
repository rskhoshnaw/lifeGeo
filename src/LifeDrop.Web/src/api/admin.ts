// Panel calls for users, devices and customers (plan step 1.17), visit planning, regions and teams (step 1.18),
// live map (step 1.19), audit viewer (step 1.20). The server checks every action again;
// permissions from /me only decide which buttons the panel shows.
import type { ApiClient } from './client.ts'
import { t } from '../i18n.ts'

export interface Me {
  id: string
  email: string | null
  roles: string[]
  permissions: string[]
  /** The kinds of work requests this person decides (step 5.170). */
  approves?: WorkKind[]
}

export interface UserSummary {
  id: string
  email: string | null
  roles: string[]
  teamId: string | null
  teamName: string | null
  regionId: string | null
  activeSessions: number
  isActive: boolean
  locked?: boolean
  city?: string | null
  phoneType?: string | null
  // Plan step 5.22: the mobile number of the staff member (WhatsApp link).
  phone?: string | null
}

export interface Role {
  id: string
  name: string
  dataScope: string
  permissions?: string[]
  userCount?: number
  isDefault?: boolean
  requiresDeviceBinding?: boolean
}

export interface RoleInput {
  name: string
  dataScope: 'tenant' | 'region' | 'own'
  requiresDeviceBinding: boolean
  permissions: string[]
}

export interface PermissionInfo {
  key: string
  group: string
}

export type DeviceStatus = 'pending' | 'approved' | 'blocked'

export interface Device {
  id: string
  userId: string
  userEmail: string | null
  label: string
  platform: string
  appVersion: string
  status: DeviceStatus
  registeredAt: string
  adminLabel?: string | null
  model?: string | null
  osVersion?: string | null
}

export interface Customer {
  id: string
  type: string
  code: string
  name: string
  status: string
  createdAt: string
  regionId: string | null
  approvalStatus: string
  // Profile (plan step 1.23-b): contact details and the most precise place; placePath lists it and the ones above it.
  phone: string | null
  address: string | null
  placeId: string | null
  placePath: PlacePathItem[] | null
  // Priority a manager gave the customer (step 1.26).
  priority: VisitPriority
  // Step 4.15: the person to talk to, a second phone and a note.
  contactName?: string | null
  phone2?: string | null
  notes?: string | null
  clinicName?: string | null
  specialty?: string | null
  cooperates?: boolean | null
  dealer?: boolean | null
  customerClass?: string | null
  // Step 5.28: the current owner and who added the customer (the e-mail is the user's name in the system).
  ownerUserId?: string | null
  ownerEmail?: string | null
  createdBy?: string | null
  createdByEmail?: string | null
}

// The filters of the customer list (step 5.28 on top of 5.2). Empty or undefined = not filtered; dates are days, YYYY-MM-DD (Iraq time).
export interface CustomerFilters {
  type?: string
  placeId?: string
  provinceId?: string
  ownerId?: string
  createdBy?: string
  createdFrom?: string
  createdTo?: string
  specialty?: string
  customerClass?: string
  hasLocation?: 'yes' | 'no' | ''
  dealer?: 'yes' | 'no' | ''
  cooperates?: 'yes' | 'no' | ''
  owes?: 'yes' | 'no' | ''   // step 5.172, only for who sees payments
}

// The query string of the filters; only what is set is sent.
export function customerFilterQuery(filters: CustomerFilters = {}): string {
  const parts: string[] = []
  const add = (name: string, value: string | undefined) => value && parts.push(`${name}=${encodeURIComponent(value)}`)
  const yesNo = (name: string, value: string | undefined) => value && parts.push(`${name}=${value === 'yes'}`)
  add('type', filters.type)
  add('placeId', filters.placeId)
  add('provinceId', filters.provinceId)
  add('ownerId', filters.ownerId)
  add('createdBy', filters.createdBy)
  add('createdFrom', filters.createdFrom)
  add('createdTo', filters.createdTo)
  add('specialty', filters.specialty)
  add('customerClass', filters.customerClass)
  yesNo('hasLocation', filters.hasLocation)
  yesNo('dealer', filters.dealer)
  yesNo('cooperates', filters.cooperates)
  yesNo('owes', filters.owes)
  return parts.length ? `&${parts.join('&')}` : ''
}

// A message for the signed-in user (plan step 1.23-c): somebody other than the owner changed a customer of the user's area.
export interface Notification {
  id: string
  // manager.message (step 4.16): entityId is the text the manager wrote.
  kind: 'customer.profile_changed' | 'customer.location_changed' | 'manager.message' | 'tracking.stopped' | 'feedback.new' | 'feedback.reply' | 'customer.owner_changed' | 'team.shift_stopped' | 'return.new' | 'return.decided' | 'transfer.sent' | 'transfer.received' | 'transfer.cancelled' | 'approval.new' | 'approval.decided'
  entityId: string
  actorId: string
  actorEmail: string | null
  customerCode: string | null
  customerName: string | null
  createdAt: string
  readAt: string | null
}

export interface PlacePathItem {
  id: string
  kind: PlaceKind
  name: string
}

// Places tree: city -> neighbourhood -> street -> alley; childCount counts the active places directly below.
export type PlaceKind = 'city' | 'neighbourhood' | 'street' | 'alley'

export interface Place {
  id: string
  parentId: string | null
  kind: PlaceKind
  name: string
  nameCkb: string | null
  nameAr: string | null
  nameEn: string | null
  status: 'active' | 'inactive'
  mergedInto: string | null
  childCount: number
  hidePrices?: boolean
  // Step 5.78: the province of a city (null / absent for a city without one and for every other kind).
  provinceId?: string | null
  provinceName?: string | null
}

// Names of one place: the main name and the optional Kurdish, Arabic and English names.
export interface PlaceNames {
  name: string
  nameCkb: string | null
  nameAr: string | null
  nameEn: string | null
}

// One row of an import file: the levels above are named, missing ones are created.
export interface ImportRow {
  kind: PlaceKind
  name: string
  city: string | null
  neighbourhood: string | null
  street: string | null
  nameCkb: string | null
  nameAr: string | null
  nameEn: string | null
  active: boolean
  province?: string | null
}

export interface ImportSummary {
  created: number
  skipped: number
}

// The general ledger (step 5.148): the chart of accounts, drafts and posted entries. In a draft the amounts are in the line's own currency; in an entry debit and credit are in the base currency.
export type GlAccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'
export interface GlAccount { id: string; code: string; name: string | null; systemKey: string | null; type: GlAccountType; parentId: string | null; isGroup: boolean; currency: string | null; manualPosting: boolean; isActive: boolean }
export interface JournalDraftLine { accountId: string; currency: string; debit: number; credit: number; note: string | null }
export interface JournalDraft { id: string; date: string; description: string | null; reference: string | null; lines: JournalDraftLine[]; version: number; createdBy: string | null; updatedAt: string }
export type JournalKind = 'manual' | 'reversal' | 'auto' | 'opening' | 'closing' | 'revaluation'
export interface MoneyBalance { accountId: string; balance: number }
export interface OpeningLine { accountId: string; code: string; name: string | null; systemKey: string | null; currency: string; amount: number; base: number }
export type OpeningProblemKey = 'started' | 'no_rate' | 'month_closed' | 'no_account_for_method' | 'old_rate' | 'no_cost' | 'not_first_day' | 'money_not_counted'
export interface OpeningReport { date: string; rate: number | null; lines: OpeningLine[]; capital: number; problems: { key: OpeningProblemKey; blocking: boolean; count: number; detail: string | null }[] }
export type IntegrityNoteKey = 'wholesale_orders' | 'payments_without_account' | 'goods_without_cost' | 'count_surplus' | 'stock_not_equal' | 'unbalanced_entries' | 'old_rate'
export interface Integrity {
  started: boolean; startDate: string | null; agrees: boolean; rows: { systemKey: string; currency: string; program: number; books: number; difference: number }[]
  notes: { key: IntegrityNoteKey; currency: string | null; count: number; amount: number | null }[]
  history: { id: number; action: 'started' | 'stopped'; entryId: string | null; entryNumber: string | null; reason: string | null; actor: string | null; at: string }[]
}
export interface Expense {
  id: string; seq: number; number: string; date: string; accountId: string; accountCode: string; accountName: string | null; accountSystemKey: string | null; paidFrom: string; currency: string; amount: number
  receiptNumber: string | null; note: string | null; entryId: string; entryNumber: string; createdBy: string | null; reversesId: string | null; reversedById: string | null
}
export interface StatementEntry { entryId: string; lineNo: number; entryNumber: string; date: string; description: string | null; reference: string | null; event: string | null; amount: number }
export interface OpenStatement { lastBalance: number; lastDate: string | null; booksBalance: number; lines: StatementEntry[] }
export interface Reconciliation {
  id: string; accountId: string; accountName: string; currency: string; date: string; balance: number; lines: number; note: string | null; createdBy: string | null; createdAt: string; cancelledBy: string | null; cancelReason: string | null; mayCancel: boolean
}
export interface JournalEntry {
  event?: string | null
  id: string; seq: number; number: string; kind: JournalKind; date: string; description: string | null; reference: string | null; total: number; createdBy: string | null; createdAt: string
  reversesId: string | null; reversesNumber: string | null; reversedById: string | null; reversedByNumber: string | null
}
export interface JournalLine { lineNo: number; accountId: string; accountCode: string; accountName: string | null; accountSystemKey: string | null; debit: number; credit: number; currency: string; amount: number; rate: number; note: string | null }
export interface JournalDetail { entry: JournalEntry; lines: JournalLine[] }
export const journalPageSize = 50
// Step 5.149: a balance is debit minus credit; above zero it stands on the debit side.
export interface LedgerRow {
  lineId: number; entryId: string; number: string; kind: JournalKind; date: string; description: string | null; note: string | null; accountCode: string; accountName: string | null; accountSystemKey: string | null
  debit: number; credit: number; currency: string; amount: number; balance: number
}
export interface AccountLedger { account: GlAccount; opening: number; debit: number; credit: number; closing: number; rows: LedgerRow[] }
export const ledgerPageSize = 100
export interface TrialBalanceRow { accountId: string; code: string; name: string | null; systemKey: string | null; type: GlAccountType; opening: number; debit: number; credit: number; closing: number }
export interface TrialBalanceReport { from: string; to: string; rows: TrialBalanceRow[]; totals: { openingDebit: number; openingCredit: number; debit: number; credit: number; closingDebit: number; closingCredit: number } }
// Step 5.150: balance is in the account's own currency, baseBalance in dinars.
export interface MoneyAccount { id: string; kind: 'cash' | 'bank' | 'wallet'; name: string; institution: string | null; accountNumber: string | null; currency: string; glAccountId: string; glCode: string; isActive: boolean; balance: number; baseBalance: number }
export interface MoneyDefault { method: string; currency: string; accountId: string }
export interface MoneyTransfer {
  id: string; seq: number; number: string; date: string; fromName: string; fromCurrency: string; amountOut: number; toName: string; toCurrency: string; amountIn: number; note: string | null
  entryId: string; entryNumber: string; createdBy: string | null; reversesId: string | null; reversedById: string | null
}
// Steps 5.151-5.157: purchasing. Prices, totals and balances are null for whoever may not see them. A balance above zero is what we owe.
export interface Supplier {
  id: string; name: string; phone: string | null; city: string | null; address: string | null; taxNumber: string | null; paymentDays: number | null; currency: string; note: string | null; isActive: boolean
  balanceIqd: number | null; balanceUsd: number | null
}
export type SupplierInput = Omit<Supplier, 'balanceIqd' | 'balanceUsd'>
export interface SupplierLine { seq: number; date: string; kind: 'opening' | 'bill' | 'payment' | 'return' | 'adjustment'; currency: string; amount: number; running: number; note: string | null; refId: string }
export type PurchaseStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'closed' | 'cancelled'
export interface PurchaseOrder {
  id: string; seq: number; number: string; supplierId: string; supplierName: string; warehouseId: string; warehouseName: string; currency: string; date: string; expectedDate: string | null; status: PurchaseStatus; total: number | null
  ordered: number; received: number; note: string | null; version: number; createdBy: string | null; approvedBy: string | null; approvedAt: string | null; firstApprovedBy?: string | null
}
export interface PurchaseOrderItem { id: string; productId: string; productCode: string; productName: string; unit: string; tracksExpiry: boolean; quantity: number; received: number; unitPrice: number | null }
export interface PurchaseOrderDetail { order: PurchaseOrder; items: PurchaseOrderItem[]; events: { action: PurchaseStatus | 'created' | 'quantity_changed' | 'first_approval'; note: string | null; actor: string | null; at: string }[] }
export interface PurchaseOrderInput {
  id: string; version: number | null; supplierId: string; warehouseId: string; currency: string; date: string; expectedDate: string | null; note: string | null; items: { productId: string; quantity: number; unitPrice: number }[]
}
export interface GoodsReceipt {
  id: string; seq: number; number: string; orderId: string; orderNumber: string; supplierName: string; warehouseId: string; warehouseName: string; date: string; deliveryNote: string | null; note: string | null; quantity: number; damaged: number
  createdBy: string | null; reversesId: string | null; reversedById: string | null
}
export interface GoodsReceiptItem { id: string; productId: string; productCode: string; productName: string; unit: string; batch: string | null; expiry: string | null; quantity: number; damaged: number }
export interface GoodsReceiptInput { id: string; orderId: string; date: string; deliveryNote: string | null; note: string | null; items: { orderItemId: string; batch: string | null; expiry: string | null; quantity: number; damaged: number }[] }
export interface PurchasingOptions { warehouses: { id: string; name: string; mayReceive: boolean }[]; products: { id: string; code: string; name: string; unit: string; tracksExpiry: boolean }[] }
export interface PurchasingSummary { activeSuppliers: number; openOrders: number; awaitingApproval: number; awaitingGoods: number }
export interface Payables { currency: string; owed: number; credit: number; overdue: number; dueThisWeek: number }
export interface BillableItem {
  receiptItemId: string; receiptId: string; receiptNumber: string; receiptDate: string; orderNumber: string; currency: string; productId: string; productCode: string; productName: string; unit: string; batch: string | null
  received: number; billable: number; orderPrice: number
}
export interface SupplierBill {
  id: string; seq: number; number: string; supplierId: string; supplierName: string; supplierNumber: string; date: string; dueDate: string; currency: string; total: number; remaining: number | null; note: string | null; createdBy: string | null
  reversesId: string | null; reversedById: string | null
}
export const costKinds = ['freight', 'customs', 'insurance', 'handling', 'other'] as const
export type CostKind = (typeof costKinds)[number]
export interface SupplierBillDetail {
  bill: SupplierBill
  items: { productCode: string; productName: string; unit: string; receiptNumber: string; orderNumber: string; quantity: number; unitPrice: number; amount: number; orderPrice: number; orderCurrency: string }[]
  costs: { kind: CostKind; receiptNumber: string; amount: number; note: string | null }[]
}
export interface SupplierBillInput {
  id: string; supplierId: string; supplierNumber: string; date: string; dueDate: string | null; currency: string; note: string | null
  items: { receiptItemId: string; quantity: number; unitPrice: number }[]; costs: { kind: CostKind; receiptId: string; amount: number; note: string | null }[]
}
export interface SupplierPayment {
  id: string; seq: number; number: string; supplierId: string; supplierName: string; billNumber: string | null; accountName: string; currency: string; amount: number; settledCurrency: string; settledAmount: number; date: string; reference: string | null; note: string | null
  status: 'submitted' | 'approved' | 'rejected' | 'cancelled'; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; createdBy: string | null; reversesId: string | null; reversedById: string | null; firstApprovedBy?: string | null
}
export interface SupplierPaymentInput { id: string; supplierId: string; billId: string | null; accountId: string; amount: number; settledCurrency: string; settledAmount: number; date: string; reference: string | null; note: string | null }
export interface ReturnableItem { receiptItemId: string; productCode: string; productName: string; unit: string; batch: string | null; expiry: string | null; good: number; damaged: number; unbilled: number; inStock: number; price: number; currency: string }
export const supplierReturnReasons = ['damaged', 'expired', 'wrong_goods', 'too_many', 'other'] as const
export interface SupplierReturn {
  id: string; seq: number; number: string; supplierId: string; supplierName: string; receiptNumber: string; warehouseName: string; date: string; reason: (typeof supplierReturnReasons)[number]; note: string | null; currency: string; quantity: number; total: number
  createdBy: string | null; reversesId: string | null; reversedById: string | null
}
export interface SupplierReturnItem { productCode: string; productName: string; unit: string; batch: string | null; expiry: string | null; quantity: number; damaged: number; billed: number; unitPrice: number; amount: number }
export interface SupplierReturnInput { id: string; receiptId: string; date: string; reason: string; note: string | null; items: { receiptItemId: string; quantity: number; damaged: number; unitPrice: number }[] }
export interface ReverseInput { id: string; date: string; reason: string }
export interface ProductCost { productId: string; code: string; name: string; unit: string; quantity: number; average: number | null; value: number | null; lastPurchase: number | null; lastPurchaseDate: string | null }
// Step 5.166. Ageing by the day of the invoice, per currency; profitability in dinars.
export interface Ageing {
  day: string; totals: { currency: string; customers: number; upTo30: number; upTo60: number; over60: number; total: number; overdue: number; count30: number; count60: number; countOver: number }[]
  rows: { customerId: string; code: string; name: string; city: string | null; currency: string; upTo30: number; upTo60: number; over60: number; total: number; overdue: number; oldest: string }[]
}
export type ProfitGroup = 'product' | 'customer' | 'seller' | 'city' | 'province' | 'warehouse' | 'manufacturer' | 'specialty' | 'month'
export interface ProfitRow { key: string | null; code: string | null; name: string | null; orders: number; quantity: number; sales: number; cost: number; profit: number; missing: boolean }
export interface Profitability { from: string; to: string; by: ProfitGroup; rows: ProfitRow[]; total: ProfitRow }
// Step 5.165. Income is above zero and costs are below, so every total is a plain sum.
export interface ProfitTotals { netSales: number; costOfSales: number; grossProfit: number; expenses: number; other: number; netProfit: number }
export interface ProfitLoss {
  from: string; to: string; beforeFrom: string; beforeTo: string; totals: ProfitTotals; beforeTotals: ProfitTotals; productsWithoutCost: number
  rows: { accountId: string; code: string; name: string | null; systemKey: string | null; section: 'income' | 'cost' | 'expense' | 'other'; amount: number; before: number }[]
}
export interface BalanceSheet {
  day: string; assets: number; liabilities: number; equity: number; profit: number
  rows: { accountId: string; code: string; name: string | null; systemKey: string | null; type: 'asset' | 'liability' | 'equity'; balance: number }[]
}
export interface CashFlowStatement {
  from: string; to: string; beforeFrom: string; beforeTo: string; opening: number; closing: number; beforeOpening: number; beforeClosing: number
  rows: { part: string; amount: number; before: number }[]
}
export interface PeriodClosing {
  writes: boolean; day: string; rate: number | null; yearProfit: number | null
  rows: { accountId: string; code: string; name: string | null; systemKey: string | null; currency: string; balance: number; base: number; newBase: number | null; difference: number | null }[]
}
// Step 5.164: it only warns. A limit of null = no limit; overdue only when days were agreed.
export interface CustomerCredit {
  limitIqd: number | null; limitUsd: number | null; paymentDays: number | null; updatedBy: string | null; updatedAt: string | null
  currencies: { currency: string; balance: number; openOrders: number; overdue: number; oldestDue: string | null; limit: number | null; overLimit: boolean }[]
}
export type WorkKind = 'journal_voucher' | 'order_discount' | 'stock_correction' | 'unbatched_handover' | 'accounting_start'
export interface WorkRule { kind: WorkKind; required: boolean; above: number | null; roles: { id: string; name: string }[]; approvers: number; mayApprove: boolean; updatedBy: string | null; updatedAt: string | null }
export interface WorkRulesState { rules: WorkRule[]; roles: { id: string; name: string }[]; plannedStart: string | null; accountingStarted: boolean }
export interface WorkRequest {
  id: string; seq: number; kind: Exclude<WorkKind, 'accounting_start'>; title: string; amount: number | null; currency: string | null; reason: string | null; status: 'submitted' | 'approved' | 'rejected' | 'cancelled'
  requestedBy: string | null; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string | null; orderId: string | null; mine: boolean; mayDecide: boolean
  percent: number | null; from: number | null; to: number | null; action: string | null; date: string | null; lines: { code: string; name: string | null; systemKey: string | null; currency: string; debit: number; credit: number; note: string | null }[]
}
export interface FinalizeLine { lineNo: number; bonus: number; batchNumber: string; expiryDate: string }
export interface NewWorkRequest {
  id: string; kind: WorkRequest['kind']; reason: string | null; orderId?: string; finalize?: { discountPercent: number; lines: FinalizeLine[]; paymentType: 'cash' | 'credit' }; draftId?: string; version?: number
  warehouseId?: string; productId?: string; count?: { quantity: number }; writeOff?: { quantity: number; reason: 'expired' | 'damaged'; note: string | null }
}
export type PaperKind = 'invoice' | 'delivery' | 'payment' | 'statement' | 'credit' | 'order' | 'receipt' | 'supplierPayment' | 'supplierStatement' | 'debit' | 'journal'
export interface DocumentTemplate {
  kind: 'all' | PaperKind; title: string | null; legalName: string | null; address: string | null; phone: string | null; email: string | null; taxNumber: string | null; footer: string | null; logo: string | null
  showLogo: boolean | null; showQr: boolean | null; showSignatures: boolean | null
}
export type SentChannel = 'whatsapp' | 'email' | 'link'
interface PaperPair { label: string; value: string }
export interface SentPaper {
  title: string; number: string; date: string; warning: string | null; party: string; partyLabel: string | null; refs: PaperPair[]; columns: string[]; rows: string[][]; strong: number[] | null; totals: PaperPair[]; note: string | null; signatures: string[]
}
export interface DocumentShare {
  id: string; seq: number; kind: PaperKind; title: string; number: string; channel: SentChannel; sentTo: string | null; sentBy: string | null; sentAt: string; expiresAt: string; opened: number; lastOpenedAt: string | null; revokedAt: string | null; mine: boolean
}
export interface DocumentFacts { company: string; kind: PaperKind; number: string; date: string; currency: string | null; amount: number | null; state: 'valid' | 'waiting' | 'cancelled' }
export interface OpenedPaper { company: string; kind: PaperKind; paper: SentPaper; letterhead: DocumentTemplate; sentAt: string; now: DocumentFacts | null }
export type ChequeStatus = 'in_hand' | 'deposited' | 'cleared' | 'bounced' | 'returned' | 'issued' | 'cancelled'
export interface Cheque {
  id: string; seq: number; number: string; direction: 'received' | 'given'; partyId: string; partyName: string; partyCode: string | null; bank: string; chequeNumber: string; currency: string; amount: number; dueDate: string; status: ChequeStatus
  overdue: boolean; note: string | null; accountName: string | null; paymentNumber: string | null; waitsForApproval: boolean; createdBy: string | null; createdAt: string; next: ChequeStatus[]
}
export interface ChequeDetail { cheque: Cheque; events: { action: ChequeStatus | 'clearing_asked' | 'clearing_refused'; note: string | null; actor: string | null; at: string }[] }
export interface ChequeSum { direction: 'received' | 'given'; currency: string; open: number; openAmount: number; overdue: number; overdueAmount: number; bounced: number; bouncedAmount: number }
export type ApprovalKind = 'purchase_order' | 'supplier_payment'
export interface Approval {
  id: string; seq: number; kind: ApprovalKind; documentId: string; number: string; supplierName: string; amount: number; currency: string; baseAmount: number | null; levels: number
  status: 'submitted' | 'approved' | 'rejected' | 'cancelled'; requestedBy: string | null; requestedAt: string; approvedByMe: boolean
  decisions: { level: number; decision: 'approved' | 'rejected'; by: string | null; at: string; note: string | null }[]
}
export interface ApprovalSummary { waiting: number; waitingValue: { currency: string; total: number }[]; approvedToday: number; rejectedToday: number }
export interface ApprovalRules { approvers: number; rules: { kind: ApprovalKind; secondLevel: boolean; aboveIqd: number | null; updatedBy: string | null; updatedAt: string | null }[] }
export interface ProductCostEvent { seq: number; kind: 'set' | 'first_purchase' | 'bill' | 'landed'; quantity: number; oldAverage: number | null; newAverage: number | null; valueChange: number; expenseChange: number; note: string | null; actor: string | null; at: string }
export interface CostRow { line: number; code: string; productId: string | null; name: string | null; state: 'new' | 'changed' | 'same' | 'unknown' | 'repeated'; quantity: number | null; oldAverage: number | null; newAverage: number | null; valueChange: number }
export interface StockValue {
  value: number; withoutCost: number; warehouses: { warehouseId: string; warehouseName: string; products: number; quantity: number; value: number; withoutCost: number }[]
  products: { warehouseId: string; productId: string; code: string; name: string; unit: string; quantity: number; average: number | null; value: number | null }[]
}
/** Purchasing lists come 50 rows at a time, the newest first; `before` is the seq of the last row that is here. */
export const documentPageSize = 50
export interface OrderFilter { customerId?: string; q?: string; sellerId?: string; driverId?: string; payment?: string; from?: string; to?: string }
export interface OrderCounts { total: number; statuses: { status: string; count: number }[]; sellers: { id: string; email: string; count: number }[]; drivers: { id: string; email: string; count: number }[] }
const orderQuery = (filter: OrderFilter & { status?: string }) => Object.entries(filter).filter(([, v]) => !!v).map(([k, v]) => `&${k}=${encodeURIComponent(v as string)}`).join('')
const listQuery = (values: Record<string, string | number | boolean | null | undefined>) =>
  `?limit=${documentPageSize}` + Object.entries(values).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false).map(([k, v]) => `&${k}=${encodeURIComponent(String(v))}`).join('')
export interface PeriodEvent { id: number; year: number; month: number; action: 'closed' | 'reopened'; reason: string; actor: string | null; at: string }

// Accounting (step 5.147): the legal company, dinars for one dollar and the months of a financial year.
export interface AccountingCompany { legalName: string; phone: string | null; city: string | null; address: string | null; taxNumber: string | null; baseCurrency: string }
export interface ExchangeRate { id: number; date: string; rate: number; note: string | null; createdBy: string | null; createdAt: string }
export interface AccountingSettings { company: AccountingCompany; postingEnabled: boolean; startDate: string | null; taxEnabled: boolean; currentRate: ExchangeRate | null; years: number[] }
export interface FiscalPeriod { id: string; year: number; month: number; startsOn: string; endsOn: string; status: 'open' | 'closed' }

export interface ShiftAlertSettings {
  shiftWindowHours: number
  stationaryMinutes: number
}

export interface CustomerDoctor {
  clinicName: string | null
  specialty: string | null
  cooperates: boolean | null
  dealer: boolean | null
  customerClass: string | null
}

export const doctorSpecialties = ['orthopedics', 'neuro_spine', 'neurology', 'psychiatry', 'pediatrics', 'women_obstetrics', 'surgery', 'kidney_urology', 'ent', 'other'] as const
export const doctorClasses = ['A+', 'A', 'B', 'C'] as const
// Customer types the panel and the app offer; a customer may carry another text (older data), which the editor keeps.
export const customerTypes = ['Pharmacy', 'MedicalAssistant', 'Doctor', 'Wholesaler', 'Other'] as const

export interface CustomerProfile {
  phone: string | null
  address: string | null
  placeId: string | null
}

export type VisitType = 'pharmacy' | 'doctor' | 'wholesaler' | 'other'
export type VisitPriority = 'high' | 'normal' | 'low'

export interface PlannedVisit {
  id: string
  userId: string
  customerId: string
  status: string
  exceptionReason: string | null
  scheduleDate: string
  visitType: VisitType
  priority: VisitPriority
  plannedTime: string | null
  isUnplanned: boolean
  customerName: string | null
  customerCode: string | null
  assigneeEmail: string | null
  // Flexible planning (plan step 1.23): manual position, times the visit was moved to another day (with the last
  // reason) and whether its day/time fits the customer's accepted hours ("none" = the customer has none).
  sortOrder: number | null
  postponeCount: number
  postponeReason: string | null
  windowStatus: 'none' | 'within' | 'outside'
  // The customer's priority from a manager (step 1.26), not the visit's own.
  customerPriority: VisitPriority
}

// Day (0 = Sunday .. 6 = Saturday) and local hours (HH:mm:ss) in which a customer accepts visits.
export interface VisitWindow {
  weekday: number
  opensAt: string
  closesAt: string
}

export interface NewVisit {
  assignedUserId: string
  customerId: string
  scheduleDate: string
  visitType: VisitType
  priority: VisitPriority
  plannedTime: string | null
}

export interface PriorityRequest {
  priority: VisitPriority
  customerIds?: string[]
  placeId?: string
}
export type PlanOrder = 'least_recent' | 'name' | 'code' | 'route'
export interface PlanRequest {
  assignedUserId: string
  scheduleDate: string
  placeId?: string | null
  regionId?: string | null
  count?: number | null
  order?: PlanOrder
  respectWindows?: boolean
  visitType?: VisitType | null
  priority?: VisitPriority | null
  customerIds?: string[] | null
}
export interface PlanCandidate {
  customerId: string
  code: string
  name: string
  type: string
  place: string | null
  lastVisitDate: string | null
  windowStatus: string
  included: boolean
  skipReason: 'outside_hours' | 'over_limit' | null
  customerPriority: VisitPriority
}
export interface PlanPreview {
  matching: number
  included: number
  candidates: PlanCandidate[]
}
export interface PlanGenerated {
  created: number
  skipped: number
  visitIds: string[]
}

export interface Product {
  id: string
  code: string
  name: string
  nameCkb: string | null
  nameAr: string | null
  nameEn: string | null
  unit: string
  currency: 'IQD' | 'USD'
  basePrice: number
  status: 'active' | 'inactive'
  specialty?: string | null
  manufacturer?: string | null
  expiryDate?: string | null
  stockQty?: number | null
  notes?: string | null
  inStock?: boolean
  photoKey?: string | null
  scientificName?: string | null
  available?: boolean
  minStock?: number | null
  reservedQty?: number | null
  bonusPercent?: number | null   // owner request 2026-12-27: the bonus limit, % of the ordered quantity
  barcode?: string | null
  packSize?: string | null
}
export interface ProductDetails {
  specialty: string | null
  manufacturer: string | null
  expiryDate: string | null
  stockQty: number | null
  notes: string | null
  scientificName?: string | null
  available?: boolean
  minStock?: number | null
  bonusPercent?: number | null
  barcode?: string | null   // null keeps it, an empty text takes it away
  packSize?: string | null   // the same
}
export interface ProductInput {
  code?: string
  name: string
  nameCkb: string | null
  nameAr: string | null
  nameEn: string | null
  unit: string
  currency: 'IQD' | 'USD'
  basePrice: number
  status: 'active' | 'inactive'
}
export interface CityPrice {
  id: string
  productId: string
  cityId: string
  cityName: string
  price: number
  validFrom: string
  validTo: string | null
}
export interface CustomerDiscount {
  id: string
  customerId: string
  productId: string | null
  productCode: string | null
  kind: 'percent' | 'amount'
  value: number
  validFrom: string
  validTo: string | null
}
export interface EffectivePrice {
  available?: boolean
  productId: string
  code: string
  name: string
  unit: string
  currency: 'IQD' | 'USD'
  listPrice: number
  listSource: 'base' | 'city'
  discounts: { id: string; kind: 'percent' | 'amount'; value: number; productId: string | null }[]
  price: number
}

const placeBody = (place: WarehousePlace) => ({
  ...(place.cityId ? { cityId: place.cityId } : {}),
  ...(place.address ? { address: place.address } : {}),
  ...(place.phone ? { phone: place.phone } : {}),
  ...(place.customerId ? { customerId: place.customerId } : {}),
})
export interface ExpiryFlag {
  id: string
  code: string
  name: string
  tracksExpiry: boolean
}

export interface Warehouse {
  id: string
  code: string
  name: string
  status: 'active' | 'inactive'
  kind?: 'company' | 'wholesaler'
  // Step 5.140b: what the warehouse needs for tracked goods at intake.
  intakePolicy?: 'manager_approval' | 'require_batch'
  cityId?: string | null
  cityName?: string | null
  address?: string | null
  phone?: string | null
  // Step 5.59: the customer (of type Wholesaler) this wholesaler warehouse is.
  customerId?: string | null
  customerName?: string | null
  // Step 5.67: the warehouse of the customer's city (only in the list for an order).
  isDefault?: boolean
}
export interface CityWarehouse {
  cityId: string
  cityName: string
  warehouseId: string
  warehouseName: string
}
// The stock of one product in one warehouse (counted false = nobody set it yet, quantity 0).
export interface WarehouseStockRow {
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  cityId: string | null
  cityName: string | null
  productId: string
  productCode: string
  productName: string
  unit: string
  quantity: number
  counted: boolean
  expiryDate?: string | null
  minStock?: number | null
  reserved?: number
  photoKey?: string | null
  damaged?: number
  barcode?: string | null
}
export interface TransferLine {
  lineNo: number
  productId: string
  productCode: string
  productName: string
  unit: string
  bucket: 'sellable' | 'damaged'
  quantity: number
  receivedQuantity: number | null
}
export interface Transfer {
  id: string
  number: string
  fromWarehouseId: string
  fromWarehouseCode: string
  fromWarehouseName: string
  toWarehouseId: string
  toWarehouseCode: string
  toWarehouseName: string
  status: 'sent' | 'received' | 'cancelled'
  note: string | null
  createdByEmail: string | null
  createdAt: string
  closedByEmail: string | null
  closedAt: string | null
  closeNote: string | null
  items: TransferLine[]
}
export interface WarehousePlace {
  cityId?: string | null
  address?: string | null
  phone?: string | null
  customerId?: string | null
}
export interface Wholesaler {
  id: string
  code: string
  name: string
  openOrders: number
  phone?: string | null
  address?: string | null
}
// A medicine in the list the wholesaler officer sends to a wholesaler (no prices).
export interface WholesalerProduct {
  code: string
  name: string
  unit: string
  scientificName: string | null
  manufacturer: string | null
}
export interface WholesalerOrder {
  id: string
  number: string
  createdAt: string
  status: string
  warehouseId: string
  wholesalerName: string
  customerId: string
  customerCode: string
  customerName: string
  contactName: string | null
  phone: string | null
  phone2: string | null
  address: string | null
  place: string | null
  currency: string
  total: number
  note: string | null
  lines: { productCode: string; productName: string; unit: string; quantity: number; unitPrice: number; lineTotal: number }[]
}
export interface MarketingTemplate {
  id: string
  name: string
  body: string
  isActive: boolean
  whatsAppName: string | null
  whatsAppLanguage: string | null
}
export interface MarketingCampaign {
  id: string
  name: string
  createdAt: string
  createdByEmail: string | null
  queued: number
  sent: number
  skipped: number
  delivery: 'manual' | 'api'
  failed: number
}
export interface MarketingMessage {
  id: string
  customerId: string
  customerName: string
  phone: string
  message: string
  status: 'queued' | 'sent' | 'skipped' | 'failed'
  error: string | null
}
export interface PlanTemplate {
  id: string
  userId: string
  userEmail: string | null
  name: string
  customers: number
  days: number
  createdAt: string
}
export interface DoctorImportRow {
  name: string
  clinicName: string | null
  specialty: string | null
  cooperates: boolean | null
  dealer: boolean | null
  customerClass: string | null
  phone: string | null
  phone2: string | null
  city: string | null
  neighbourhood: string | null
  street: string | null
  address: string | null
  latitude: number | null
  longitude: number | null
  notes: string | null
  visitorEmail: string | null
}
// Plan step 5.172: a list of customers of every type, and of products.
export interface CustomerImportRow extends DoctorImportRow { type: string | null; code: string | null }
export interface ProductImportRow {
  code: string | null; name: string | null; nameCkb: string | null; nameAr: string | null; nameEn: string | null; unit: string | null; currency: string | null; price: number | null; manufacturer: string | null
  scientificName: string | null; specialty: string | null; barcode: string | null; packSize: string | null; minStock: number | null; tracksExpiry: boolean | null
}
export interface ProductImportResult { created: number; existing: number; errors: { row: number; field: string; code: string }[]; dryRun: boolean }
export interface CurrencyAmount { currency: string; amount: number }
export interface CustomerFigures { customerId: string; lastVisitAt: string | null; balance: CurrencyAmount[] | null; bought: CurrencyAmount[] | null }
export interface PhoneOwners { customers: { id: string; code: string; name: string }[]; others: number }
// Steps 5.173-5.175: drafts of orders, saved filters and muted notifications of the signed-in user.
export interface OrderDraftBody { warehouseId: string | null; note: string | null; lines: { productId: string; quantity: number }[] }
export interface OrderDraft { id: string; customerId: string | null; customerCode: string | null; customerName: string | null; body: OrderDraftBody; updatedAt: string }
export interface SavedView { id: string; page: string; name: string; filters: object }
export interface NotificationChoices { kinds: string[]; muted: string[] }
export interface SalesPart { id: string; code: string; name: string; quantity: number; orders: number; amount: number }
export interface SalesDetail {
  from: string; to: string; currency: string; days: { day: string; orders: number; amount: number }[]; products: SalesPart[]; customers: SalesPart[]
  invoices: { orderId: string; invoice: string; orderNumber: string; day: string; customerName: string; seller: string | null; total: number }[]
}
export interface CommissionRate { id: string; userId: string | null; email: string | null; basis: 'sales' | 'collected'; percent: number; validFrom: string; setBy: string | null; setAt: string }
export interface CommissionReport { month: string; rows: { userId: string; email: string | null; basis: 'sales' | 'collected'; percent: number; currency: string; base: number; commission: number }[] }
export interface DeliverInput { receiverName: string; note: string | null; signature: string | null; lines: { lineNo: number; quantity: number; reason: string | null }[] }
export interface DoctorImportResult {
  created: number
  duplicates: number
  errors: { row: number; field: string; code: string }[]
  dryRun: boolean
}
export interface OrderLine {
  lineNo: number
  productId: string
  productCode: string
  productName: string
  unit: string
  quantity: number
  listPrice: number
  unitPrice: number
  lineTotal: number
  discounts: { id: string; kind: 'percent' | 'amount'; value: number }[]
  preparedQuantity?: number | null
  shortageReason?: string | null
  deliveredQuantity?: number | null
  deliveryReason?: string | null
  bonus?: number   // step 5.103: free units given with the line
  bonusPercent?: number | null   // the product's bonus limit now (owner request 2026-12-27)
  bonusOverLimit?: boolean       // the saved bonus is more than that limit: shown in red
  batchNumber?: string | null    // step 5.101: the batch (دسته) and its expiry day, entered at finalizing
  expiryDate?: string | null
  photoKey?: string | null   // step 5.172: the product's photo now, shown beside the line in order details
}
export interface OrderStep {
  status: string
  actorEmail: string | null
  note: string | null
  at: string
  distanceMeters?: number | null
}
export interface DeliveryInfo {
  receiverName: string | null
  deliveryNote: string | null
  failureReason: string | null
  phone?: string | null
  address?: string | null
  latitude?: number | null
  longitude?: number | null
}
export interface StaffMember {
  userId: string
  email: string | null
}
export interface Driver {
  id: string
  email: string | null
  warehouseIds?: string[]   // step 5.102: the warehouses the driver is staff of
}
export interface PaymentStep {
  status: string
  actorEmail: string | null
  note: string | null
  at: string
}
export interface Payment {
  id: string
  number: string
  customerId: string
  customerCode: string
  customerName: string
  orderId: string | null
  orderNumber: string | null
  method: 'cash' | 'fastpay' | 'fib' | 'other'
  currency: 'IQD' | 'USD'
  amount: number
  reference: string | null
  note: string | null
  status: 'collected' | 'confirmed' | 'voided' | 'superseded'
  receivedByEmail: string | null
  confirmedByEmail: string | null
  closedReason: string | null
  createdAt: string
  history?: PaymentStep[] | null
  direction?: 'in' | 'out'
}
export interface NewPaymentInput {
  customerId: string
  orderId: string | null
  method: string
  currency: string
  amount: number
  reference: string | null
  note: string | null
  clientRef: string
  // "out" = a refund, money paid back to the customer (finance manager, step 5.55).
  direction?: 'in' | 'out'
}
export interface BalanceItem {
  currency: string
  delivered: number
  confirmed: number
  collected: number
  balance: number
  returned?: number
  refunded?: number
}
// Customer returns (step 5.54). Destination: warehouse (back on the shelf) or damaged (damaged/expired goods, counted apart). Status: requested, approved, rejected, cancelled.
export type ReturnReason = 'damaged' | 'expired' | 'wrong_item' | 'customer_request' | 'other'
export type ReturnDestination = 'warehouse' | 'damaged'
export const returnReasons: ReturnReason[] = ['damaged', 'expired', 'wrong_item', 'customer_request', 'other']
export interface ReturnLine {
  lineNo: number
  productId: string
  productCode: string
  productName: string
  unit: string
  quantity: number
  unitPrice: number
  lineTotal: number
  reason: ReturnReason
  destination: ReturnDestination
  stockApplied: boolean | null
  decision?: 'approved' | 'rejected' | null
}
export interface CustomerReturn {
  id: string
  number: string
  customerId: string
  customerCode: string
  customerName: string
  orderId: string | null
  orderNumber: string | null
  warehouseId: string | null
  warehouseName: string | null
  status: 'requested' | 'approved' | 'rejected' | 'cancelled'
  currency: 'IQD' | 'USD'
  total: number
  note: string | null
  createdBy: string
  createdByEmail: string | null
  decisionNote: string | null
  decidedByEmail: string | null
  decidedAt: string | null
  createdAt: string
  items: ReturnLine[]
  pricesHidden?: boolean
  photoIds?: string[]
}
export interface NewReturnInput {
  customerId: string
  orderId: string | null
  warehouseId: string | null
  note: string | null
  clientRef: string
  items: { productId: string; quantity: number; reason: ReturnReason; destination: ReturnDestination }[]
}
export interface DamagedGoods {
  productId: string
  productCode: string
  productName: string
  unit: string
  reason: string
  quantity: number
  value: number
  currency: string
}
export interface CustomerBalance {
  customerId: string
  items: BalanceItem[]
}
// One line of a customer's statement (step 5.133); running is the balance of its currency after the line.
export interface StatementLine {
  at: string
  currency: string
  kind: 'invoice' | 'payment' | 'return_credit' | 'refund' | 'adjustment'
  amount: number
  running: number
  orderId: string | null
  paymentId: string | null
  note: string | null
}
export interface CustomerStatement {
  customerId: string
  lines: StatementLine[]
}
// One day and currency of the cash and credit report (step 5.136).
export interface DailyCashRow {
  day: string
  currency: string
  cashSales: number
  creditSales: number
  received: number
  paidOut: number
}
// One batch that expires soon (step 5.135).
export interface ExpiringBatchRow {
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  productId: string
  productCode: string
  productName: string
  unit: string
  batchNumber: string
  expiryDate: string
  quantity: number
  daysLeft: number
}
// One row of the warehouse movement report (step 5.134): balance before the period, in, out (negative) and the balance after it.
export interface StockMovementRow {
  warehouseId: string
  warehouseCode: string
  warehouseName: string
  productId: string
  productCode: string
  productName: string
  unit: string
  opening: number
  in: number
  out: number
  closing: number
}
export interface VisitDetails {
  visitId: string
  visitType: string
  purpose: string
  personMet: string | null
  personRole: string | null
  needs: string | null
  products: { id: string; code: string; name: string }[]
  specialty: string | null
  dailyPatients: number | null
  monthlySales: number | null
  competitors: string | null
  monthlyVolume: number | null
  paymentTerms: string | null
  note?: string | null
  currency: string | null
  updatedAt: string
}
export interface FollowUp {
  id: string
  customerId: string
  customerCode: string
  customerName: string
  subject: string
  dueDate: string
  assigneeId: string
  assigneeEmail: string | null
  createdBy: string
  createdByEmail: string | null
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled'
  isOverdue: boolean
  resultNote: string | null
  cancelReason: string | null
  createdAt: string
  completedAt: string | null
}
export interface Alert {
  id: string
  kind: 'followup_overdue' | 'visit_delayed' | 'visit_long_stay' | 'tracking_gap' | 'new_device' | 'gps_mocked' | 'impossible_speed' | 'clock_tamper' | 'outside_area' | 'poor_accuracy' | 'device_mismatch' | 'impossible_travel' | 'short_stay' | 'low_coverage' | 'stationary' | 'short_shift' | 'connection_errors'
  category: 'operational' | 'security'
  severity: 'info' | 'warning' | 'critical'
  subjectEmail: string | null
  customerCode: string | null
  customerName: string | null
  detail: string | null
  status: 'new' | 'seen' | 'handled'
  occurredAt: string
  handledByEmail: string | null
  handledNote: string | null
  evidence?: string | null
  handledOutcome?: 'valid' | 'suspicious' | 'fraud' | null
}
// Security alerts about behaviour: handling them needs the result of the review (step 2.10).
export const reviewedAlertKinds = ['gps_mocked', 'impossible_speed', 'clock_tamper', 'outside_area', 'poor_accuracy', 'device_mismatch', 'impossible_travel', 'short_stay']
// Route history of one user on one day (step 2.11, decision D6): points in time order, stops (5 minutes within 50 m), check-ins/outs and shifts.
export interface RoutePoint {
  latitude: number
  longitude: number
  accuracyMeters: number
  capturedAt: string
  isMocked: boolean
  // Plan step 5.24: the shift of the point (an older server sends none).
  shiftId?: string | null
}
export interface RouteStop {
  from: string
  to: string
  seconds: number
  latitude: number
  longitude: number
  customerName: string | null
  customerDistanceMeters: number | null
  shiftId?: string | null
}
export interface RouteVisitEvent {
  kind: 'check_in' | 'check_out'
  accepted: boolean
  rejectionReason: string | null
  capturedAt: string
  latitude: number
  longitude: number
  customerName: string | null
  radiusMeters: number | null
  isMocked: boolean
}
export interface RouteHistory {
  userId: string
  email: string | null
  date: string
  shifts: { shiftId: string; startedAt: string; endedAt: string | null; pointCount: number; pointsPurged: boolean }[]
  points: RoutePoint[]
  stops: RouteStop[]
  events: RouteVisitEvent[]
  truncated: boolean
}
// A visitor and a product of a month: the target (null when none was set) and what was delivered of the orders the visitor placed (plan step 5.5).
export interface TargetRow {
  userId: string
  userEmail: string | null
  productId: string
  productCode: string
  productName: string
  unit: string
  target: number | null
  actual: number
}
// A city and a product of a month (step 5.76): the target and what was delivered to the customers of the city, whoever placed the orders.
// Customers who have not ordered for a while (step 5.88); daysSince counts from the last order, or from the day he was added when he never ordered.
export interface LapsedCustomer {
  id: string
  code: string
  name: string
  city: string | null
  ownerEmail: string | null
  lastOrderAt: string | null
  daysSince: number
}
// A / B / C by how often a customer ordered in the last 180 days (step 5.91), with the priority he has and the one that would fit.
export interface CustomerSegment {
  id: string
  code: string
  name: string
  city: string | null
  segment: 'A' | 'B' | 'C' | 'none'
  orders: number
  lastOrderAt: string | null
  priority: VisitPriority
  suggestedPriority: VisitPriority
}
// What to offer when an order is taken (step 5.89): the products of his last order and the ones he orders often, with the quantity of the latest time.
export interface SuggestedProduct {
  productId: string
  code: string
  name: string
  unit: string
  quantity: number
  orders: number
}
export interface SuggestedOrder {
  lastOrderAt: string | null
  lastOrder: SuggestedProduct[]
  frequent: SuggestedProduct[]
}
// Do visits lead to orders? (step 5.98) Per visitor: completed visits, those whose window is over (matured) and, of those, how many were followed by an order; rate in percent.
export interface VisitImpactRow {
  userId: string
  email: string | null
  teamName: string | null
  completed: number
  matured: number
  withOrder: number
  rate: number | null
}
export interface VisitImpact {
  from: string
  to: string
  days: number
  total: VisitImpactRow
  rows: VisitImpactRow[]
}
// How many times each customer was visited (step 5.114). lastVisit = date of the last completed visit.
export interface VisitCountRow {
  customerId: string
  code: string
  name: string
  type: string
  completed: number
  failed: number
  visitors: number
  lastVisit: string | null
}
export interface VisitListRow {
  visitId: string
  date: string
  arrivedAt: string | null
  userId: string
  email: string | null
  teamName: string | null
  customerId: string
  code: string
  name: string
  type: string
  city: string | null
  status: string
  unplanned: boolean
  outcome: string | null
  note: string | null
}

export interface VisitList {
  from: string
  to: string
  truncated: boolean
  rows: VisitListRow[]
}

export interface VisitCounts {
  from: string
  to: string
  customers: number
  completed: number
  failed: number
  truncated: boolean
  rows: VisitCountRow[]
}
// The customers each visitor added in a month (step 5.95). userId = 00000000-... is the total of that month. Month = the first day, "2026-10-01".
export interface NewCustomerRow {
  userId: string
  email: string | null
  teamName: string | null
  month: string
  total: number
  approved: number
  cooperates: number
  notCooperates: number
  withLocation: number
  byType: Record<string, number>
}
export interface NewCustomersReport {
  fromMonth: string
  toMonth: string
  months: NewCustomerRow[]
  rows: NewCustomerRow[]
}
// Stock shortages noted in the field (step 5.94): the open reports of the last days per product, and one by one.
export interface ShortageProduct {
  productId: string
  code: string
  name: string
  reports: number
  customers: number
  lastReportedAt: string
}
export interface Shortage {
  id: string
  customerId: string
  customerCode: string
  customerName: string
  productId: string
  productCode: string
  productName: string
  note: string | null
  reportedByEmail: string | null
  createdAt: string
}
export interface ShortageSummary {
  days: number
  products: ShortageProduct[]
  open: Shortage[]
}
// A province groups cities (step 5.78); it is not a level of the places tree. cityCount: the cities that point to it.
export interface Province {
  id: string
  name: string
  nameCkb: string | null
  nameAr: string | null
  nameEn: string | null
  cityCount: number
}
export interface CityTargetRow {
  cityId: string
  cityName: string | null
  productId: string
  productCode: string
  productName: string
  unit: string
  target: number | null
  actual: number
}

// A day of a month on which the user had a shift, with the points still kept for it (plan step 5.4).
export interface RouteDay {
  date: string
  shifts: number
  points: number
}
// What happened with one customer (plan step 5.4); orders is null when the reader may not read orders.
export interface CustomerHistory {
  visits: {
    id: string
    date: string
    status: string
    visitType: string
    userEmail: string | null
    checkInAt: string | null
    checkOutAt: string | null
    outcome: string | null
    note: string | null
    reason: string | null
  }[]
  orders:
    | {
        id: string
        number: string
        createdAt: string
        status: string
        currency: string
        total: number
        pricesHidden: boolean
        createdByEmail: string | null
        lines: { productName: string; quantity: number; deliveredQuantity: number | null }[]
      }[]
    | null
}
export interface TrackableUser {
  id: string
  email: string | null
  teamName: string | null
}
// A located customer of the reader's area for the map: clustered, with the check-in circle (radius in metres).
export interface MapCustomer {
  id: string
  code: string
  name: string
  type: string
  latitude: number
  longitude: number
  geofenceRadiusMeters: number
  cooperates?: boolean   // step 5.96: the customer cooperates: drawn green, the others red
}
// KPI report (step 2.12): counts per user and in total; a rate is null when its denominator is 0. docs/KPI.md has every definition.
export interface KpiCounts {
  visitsPlanned: number
  visitsCompleted: number
  visitsFailed: number
  delayBase: number
  delayedVisits: number
  newCustomers: number
  approvedNewCustomers: number
  orders: number
  ordersDelivered: number
  ordersDeliveryFailed: number
  orderTotals: { currency: string; total: number }[]
  followUpBase: number
  followUpsOverdue: number
  // Step 5.73: samples given, money received (confirmed / waiting for the finance manager) and approved returns, per currency. A result saved before these existed lacks them.
  samples?: number
  paymentsConfirmed?: { currency: string; total: number }[] | null
  paymentsWaiting?: { currency: string; total: number }[] | null
  returnsApproved?: number
  returnTotals?: { currency: string; total: number }[] | null
  // Step 5.74: orders minus approved returns per currency (negative when a currency has only returns).
  netSales?: { currency: string; total: number }[] | null
}
export interface SalesRow {
  id: string | null
  name: string | null
  orders: number
  ordersDelivered: number
  orderTotals: { currency: string; total: number }[]
  returnsApproved: number
  returnTotals: { currency: string; total: number }[]
  netSales: { currency: string; total: number }[]
}
export interface SalesReport {
  from: string
  to: string
  by: 'warehouse' | 'city' | 'province'
  total: SalesRow
  rows: SalesRow[]
}
export interface KpiRates {
  visitCompletion: number | null
  visitFailure: number | null
  delay: number | null
  orderDelivery: number | null
  followUpOverdue: number | null
}
export interface KpiRow {
  userId: string
  email: string | null
  teamName: string | null
  counts: KpiCounts
  rates: KpiRates
}
export interface KpiReport {
  from: string
  to: string
  total: KpiRow
  users: KpiRow[]
  alerts: { kind: string; category: string; total: number; handled: number; valid: number; suspicious: number; fraud: number }[]
}
// One calendar month of one user's KPIs (step 5.29); month is "yyyy-MM". A month without data has zero counts and no rates.
export interface KpiPeriod {
  month: string
  counts: KpiCounts
  rates: KpiRates
}
// A user's month with the month before, the same month a year earlier and 12 months of trend (oldest first, ends with the month).
export interface KpiCompare {
  userId: string
  email: string | null
  month: string
  current: KpiPeriod
  previous: KpiPeriod
  lastYear: KpiPeriod
  trend: KpiPeriod[]
}
// Feedback from the field (step 5.30): a suggestion, a complaint or a note, optionally about a customer, with photos; managers answer and set the status.
export type FeedbackKind = 'suggestion' | 'complaint' | 'note'
export type FeedbackStatus = 'new' | 'in_review' | 'done'
export interface FeedbackReply {
  id: string
  userId: string
  userEmail: string | null
  body: string
  createdAt: string
}
export interface Feedback {
  id: string
  kind: FeedbackKind
  body: string
  status: FeedbackStatus
  createdAt: string
  updatedAt: string
  userId: string
  userEmail: string | null
  customerId: string | null
  customerCode: string | null
  customerName: string | null
  photoIds: string[]
  replies: FeedbackReply[]
}
export interface FeedbackFilters {
  status?: FeedbackStatus | ''
  kind?: FeedbackKind | ''
  userId?: string
}
export interface Sample {
  id: string
  number: string
  customerCode: string
  customerName: string
  productCode: string
  productName: string
  unit: string
  quantity: number
  recipientName: string | null
  batchNumber: string | null
  expiryDate: string | null
  note: string | null
  distributedByEmail: string | null
  status: 'given' | 'voided'
  voidReason: string | null
  createdAt: string
}
export interface Order {
  id: string
  number: string
  customerId: string
  customerCode: string
  customerName: string
  visitId: string | null
  warehouseId: string
  warehouseName: string
  createdBy: string
  createdByEmail: string | null
  status: 'placed' | 'preparing' | 'ready' | 'handed_over' | 'picked_up' | 'on_the_way' | 'delivered' | 'delivery_failed' | 'cancelled'
  currency: 'IQD' | 'USD'
  total: number
  note: string | null
  cancelReason: string | null
  createdAt: string
  items: OrderLine[]
  driverId?: string | null
  driverEmail?: string | null
  history?: OrderStep[] | null
  delivery?: DeliveryInfo | null
  // Step 5.103: a percentage off the whole order (total is the net amount, grossTotal the amount before it) and who finalized the order.
  discountPercent?: number
  grossTotal?: number | null
  finalizedAt?: string | null
  finalizedByEmail?: string | null
  // Step 5.101 (invoices): cash or credit; the invoice number (one series per warehouse and year from 10000, given once at the first finalizing).
  paymentType?: 'cash' | 'credit'
  invoiceNumber?: number | null
  invoiceYear?: number | null
  // Step 5.105: what is paid for this invoice (hand-linked payments, collected or confirmed), what is still owed and the status.
  paidAmount?: number
  balance?: number
  paymentStatus?: 'unpaid' | 'partial' | 'paid'
  pricesHidden?: boolean   // step 4.42: every amount is 0 for this reader
}
export interface CreatedOrder {
  id: string
  number: string
  currency: 'IQD' | 'USD'
  total: number
  replayed: boolean
  stockWarnings?: string[] | null
  creditWarnings?: ('over_limit' | 'overdue')[] | null
}
export interface NewOrderInput {
  customerId: string
  warehouseId: string
  visitId?: string | null
  clientRef: string
  note: string | null
  items: { productId: string; quantity: number }[]
}

export interface Region {
  id: string
  name: string
  hidePrices?: boolean
}

export interface Team {
  id: string
  name: string
  regionId: string
  leaderUserId?: string | null
  leaderEmail?: string | null
}

// One user on shift (plan step 1.19, decision D3). Without tracking.read for that user, precise is false and the
// coordinates are null; isLive is false when the last point is older than 5 minutes.
export interface LiveMapEntry {
  userId: string
  email: string | null
  teamName: string | null
  shiftStartedAt: string
  lastUpdateAt: string | null
  isLive: boolean
  precise: boolean
  latitude: number | null
  longitude: number | null
  accuracyMeters: number | null
  isMocked: boolean | null
  lastCustomerName: string | null
  lastVisitAt: string | null
  deviceLabel?: string | null
  lastSeenAt?: string | null
  health?: LiveMapHealth | null
  phone?: string | null
}

// State of the phone, reported with the heartbeat (plan step 5.17). null = unknown, never a problem by itself.
export interface LiveMapHealth {
  appVersion: string | null
  platform: string | null
  osVersion: string | null
  deviceModel: string | null
  locationPermission: string | null
  preciseLocation: boolean | null
  locationServices: boolean | null
  notifications: boolean | null
  batteryExempt: boolean | null
  backgroundRefresh: string | null
  batteryPercent: number | null
  lowPower: boolean | null
}

export interface AuditEntry {
  id: string
  actorId: string
  actorEmail: string | null
  action: string
  entityId: string
  occurredAt: string
}

// Filters of the audit search; dates are Iraq local days (YYYY-MM-DD), inclusive.
export interface AuditFilter {
  action?: string
  actorId?: string
  entityId?: string
  fromDate?: string
  toDate?: string
}

export const auditPageSize = 50

export function auditQuery(filter: AuditFilter, after?: AuditEntry): string {
  const params = new URLSearchParams({ limit: String(auditPageSize) })
  if (filter.action) params.set('action', filter.action)
  if (filter.actorId) params.set('actorId', filter.actorId)
  if (filter.entityId) params.set('entityId', filter.entityId)
  if (filter.fromDate) params.set('from', `${filter.fromDate}T00:00:00+03:00`)
  if (filter.toDate) params.set('to', `${filter.toDate}T23:59:59.999+03:00`)
  if (after) {
    params.set('cursorOccurredAt', after.occurredAt)
    params.set('cursorId', after.id)
  }
  return `/audit-logs?${params.toString()}`
}

// Connection errors reported by the mobile app (plan step 5.10): errors that never reached the server, sent later by the app. The password is never part of one.
export interface ClientError {
  id: string
  reportedAt: string
  occurredAt: string
  stage: 'company_lookup' | 'device_register' | 'login' | 'other'
  errorKind: 'dns' | 'timeout' | 'tls' | 'http' | 'other'
  errorType: string
  message: string
  enteredCompanyCode: string | null
  enteredEmail: string | null
  deviceId: string | null
  appVersion: string | null
  platform: string | null
}

export const clientErrorStages = ['company_lookup', 'device_register', 'login', 'other'] as const
export const clientErrorPageSize = 50

export function clientErrorsQuery(stage?: string, after?: ClientError): string {
  const params = new URLSearchParams({ limit: String(clientErrorPageSize) })
  if (stage) params.set('stage', stage)
  if (after) {
    params.set('cursorReportedAt', after.reportedAt)
    params.set('cursorId', after.id)
  }
  return `/client-errors?${params.toString()}`
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string | null
  constructor(status: number, code: string | null) {
    super(code ?? `HTTP ${status}`)
    this.status = status
    this.code = code
  }
}

// Custom visit-form fields (step 3.2, part 2): forms.manage defines them.
export interface FormField {
  id: string
  key: string
  type: 'text' | 'number' | 'choice' | 'yes_no' | 'date'
  appliesTo: 'all' | 'pharmacy' | 'doctor' | 'wholesaler' | 'other'
  labelEn: string | null
  labelCkb: string | null
  labelAr: string | null
  labelFa: string | null
  options: string[]
  isRequired: boolean
  sortOrder: number
  isActive: boolean
}
export interface NewFormField {
  key: string
  type: FormField['type']
  appliesTo: FormField['appliesTo']
  labelEn: string
  labelCkb: string
  labelAr: string
  labelFa: string
  options: string[]
  isRequired: boolean
  sortOrder: number
}

// Saved and scheduled reports (step 3.2, part 1).
export interface ReportSchedule {
  frequency: 'daily' | 'weekly' | 'monthly'
  weekday: number | null
  dayOfMonth: number | null
  hour: number
  isActive: boolean
  nextRunAt: string | null
  lastRunAt: string | null
}
export interface SavedReport {
  id: string
  name: string
  range: string
  from: string | null
  to: string | null
  regionId: string | null
  teamId: string | null
  customerType: string | null
  schedule: ReportSchedule | null
  createdAt: string
}
export interface SaveReport {
  name: string
  range: string
  from?: string
  to?: string
  regionId?: string
  teamId?: string
  customerType?: string
  schedule?: { frequency: string; weekday?: number; dayOfMonth?: number; hour: number; isActive: boolean }
}
export interface ReportRun {
  id: string
  reportId: string
  trigger: 'manual' | 'schedule'
  status: 'ok' | 'failed'
  errorCode: string | null
  from: string
  to: string
  ranAt: string
}
export interface ReportRunDetail {
  run: ReportRun
  report: KpiReport | null
}

// Platform (step 3.1): the Super Admin of the platform company.
export interface Tenant {
  id: string
  code: string
  name: string
  isActive: boolean
  users: number
  activeUsers: number
  industry?: string | null
  hiddenModules?: string[]
  textOverrides?: Record<string, Partial<Record<'ckb' | 'ar' | 'en' | 'tr' | 'fa', string>>>
}
export const companyModules = ['catalog', 'orders', 'payments', 'samples', 'followups', 'warehouse'] as const

export interface TenantProfileInput {
  industry: string | null
  hiddenModules: string[]
  textOverrides: Record<string, Partial<Record<'ckb' | 'ar' | 'en' | 'tr' | 'fa', string>>>
  reason: string
}
export interface TenantAuditEntry {
  id: string
  actorId: string
  actorEmail: string | null
  action: string
  entityId: string
  occurredAt: string
}
export interface PlatformAuditEntry {
  id: string
  actorId: string
  actorEmail: string | null
  action: string
  targetTenantId: string | null
  targetTenantCode: string | null
  reason: string | null
  detail: string | null
  occurredAt: string
}

export const approves = (me: Me | null, kind: WorkKind): boolean => me?.approves?.includes(kind) ?? false

export function can(me: Me | null, ...keys: string[]): boolean {
  return me !== null && keys.some((key) => me.permissions.includes(key))
}

// Keys match the server rules of each route (see docs/phase0-api-access-matrix.md).
export const Permissions = {
  users: ['sessions.kill', 'user.manageroles', 'system.admin'],
  killSessions: ['sessions.kill'],
  assignRoles: ['user.manageroles', 'system.admin'],
  devices: ['device.approve', 'devices.manage', 'system.admin'],
  customers: ['customers.read'],
  editCustomers: ['customers.write'],
  moveCustomers: ['customers.location.write'],
  places: ['places.manage'],
  catalog: ['catalog.read'],
  orders: ['orders.read', 'orders.create'],
  payments: ['payments.read', 'payments.record'],
  recordPayments: ['payments.record'],
  samples: ['samples.read', 'samples.record'],
  followUps: ['followups.read', 'followups.create'],
  alerts: ['alerts.read', 'alerts.security.read'],
  handleAlerts: ['alerts.handle'],
  createFollowUps: ['followups.create'],
  manageFollowUps: ['followups.manage'],
  manageSamples: ['samples.manage'],
  recordSamples: ['samples.record'],
  sendMessages: ['notifications.send'],
  managePayments: ['payments.manage'],
  createOrders: ['orders.create'],
  cancelOrders: ['orders.cancel'],
  manageWarehouses: ['warehouses.manage'],
  anyWarehouse: ['orders.anywarehouse'],
  warehouseWork: ['warehouse.work'],
  finalizeOrders: ['orders.finalize'],
  wholesalerWork: ['wholesaler.work'],
  marketing: ['marketing.use', 'marketing.manage'],
  useMarketing: ['marketing.use'],
  manageMarketing: ['marketing.manage'],
  manageCatalog: ['catalog.manage'],
  approveCustomers: ['customers.approve'],
  planVisits: ['visits.write'],
  cancelVisits: ['visits.cancel'],
  regions: ['regions.read'],
  manageRegions: ['regions.manage'],
  readTeams: ['teams.read'],
  manageTeams: ['teams.manage'],
  liveMap: ['tracking.read', 'tracking.summary'],
  routeHistory: ['tracking.read'],
  returns: ['returns.read', 'returns.create', 'returns.approve'],
  approveReturns: ['returns.approve'],
  deliveryWork: ['delivery.work'],
  createReturns: ['returns.create'],
  reports: ['reports.read'],
  feedback: ['feedback.manage'],
  targets: ['targets.read'],
  manageTargets: ['targets.manage'],
  forms: ['forms.manage'],
  platform: ['platform.tenants.manage'],
  audit: ['audit.read'],
  clientErrors: ['client_errors.read'],
  finance: ['finance.read', 'finance.post', 'finance.manage'],
  postJournals: ['finance.post'],
  manageFinance: ['finance.manage'],
  approveFinance: ['finance.approve'],
  readApprovals: ['finance.approve', 'costs.read'],
  costs: ['costs.read'],
  purchasing: ['purchasing.read', 'purchasing.manage', 'purchasing.receive', 'purchasing.bills', 'finance.approve'],
  managePurchasing: ['purchasing.manage'],
  receiveGoods: ['purchasing.receive'],
  supplierBills: ['purchasing.bills'],
  purchasePrices: ['costs.read', 'purchasing.bills', 'finance.approve'],
} as const

// Iraq local date (Asia/Baghdad) as YYYY-MM-DD, the server's "today" for visit plans.
export function iraqToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(now)
}

export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return t('web.error.network')
  switch (error.status) {
    case 400:
      if (error.code === 'WRONG_PASSWORD') return t('web.account.wrongPassword')
      if (error.code === 'INVALID_PRICE') return t('web.error.invalidPrice')
      return t('web.error.badData')
    case 403:
      return t('web.error.forbidden')
    case 404:
      return t('web.error.notFound')
    case 409:
      if (error.code === 'CUSTOMER_NOT_APPROVED') return t('web.error.customerNotApproved')
      if (error.code === 'DUPLICATE_NAME') return t('web.error.duplicateName')
      if (error.code === 'DUPLICATE_BARCODE') return t('web.error.duplicateBarcode')
      if (error.code === 'DUPLICATE_CODE') return t('web.error.duplicateCode')
      if (error.code === 'WAREHOUSE_NOT_ALLOWED') return t('web.error.warehouseNotAllowed')
      if (error.code === 'NO_CITY_WAREHOUSE') return t('web.error.noCityWarehouse')
      if (error.code === 'PLACE_MERGE_BLOCKED_WAREHOUSE') return t('web.error.placeMergeBlockedWarehouse')
      if (error.code === 'PLACE_MERGE_BLOCKED_PRICES') return t('web.error.placeMergeBlockedPrices')
      if (error.code === 'PLACE_MERGE_BLOCKED_TARGETS') return t('web.error.placeMergeBlockedTargets')
      if (error.code === 'PLACE_MERGE_BLOCKED_PRICE_VISIBILITY') return t('web.error.placeMergeBlockedPriceVisibility')
      if (error.code === 'PLACE_MERGE_BLOCKED_PROVINCE') return t('web.error.placeMergeBlockedProvince')
      if (error.code === 'PROVINCE_IN_USE') return t('web.error.provinceInUse')
      if (error.code === 'DUPLICATE_CODE_INACTIVE') return t('web.error.duplicateCodeInactive')
      if (error.code === 'OUT_OF_STOCK') return t('web.error.outOfStock')
      if (error.code === 'RETURN_TOO_MUCH') return t('web.error.returnTooMuch')
      if (error.code === 'REFUND_TOO_MUCH') return t('web.error.refundTooMuch')
      if (error.code === 'JOURNAL_NOT_BALANCED') return t('web.error.journalNotBalanced')
      if (error.code === 'PERIOD_NOT_OPEN') return t('web.error.periodNotOpen')
      if (error.code === 'STILL_IN_USE') return t('web.error.stillInUse')
      if (error.code === 'PERIOD_NOT_FINISHED') return t('web.error.periodNotFinished')
      if (error.code === 'PERIOD_ORDER') return t('web.error.periodOrder')
      if (error.code === 'NO_EXCHANGE_RATE') return t('web.gl.rateMissing')
      if (error.code === 'ACCOUNT_NOT_ALLOWED') return t('web.error.accountNotAllowed')
      if (error.code === 'ALREADY_REVERSED') return t('web.error.alreadyReversed')
      if (error.code === 'MORE_THAN_ORDERED') return t('web.error.moreThanOrdered')
      if (error.code === 'BATCH_REQUIRED') return t('web.error.batchRequired')
      if (error.code === 'STOCK_GONE') return t('web.error.stockGone')
      if (error.code === 'APPROVAL_REQUIRED') return t('web.error.approvalRequired')
      if (error.code === 'UNBATCHED_APPROVAL_REQUIRED') return t('web.error.unbatched')
      if (error.code === 'INVALID_STATE') return t('web.error.wrongState')
      if (error.code === 'CONCURRENCY_CONFLICT') return t('web.error.changedMeanwhile')
      return t('web.error.conflict')
    case 429:
      return t('web.error.tooMany')
    default:
      return t('web.error.server')
  }
}

export interface ChannelStatus {
  enabled: boolean
  botUsername: string | null
  telegramLinked: boolean
}
export interface TelegramLink {
  code: string
  botUsername: string | null
  expiresAt: string
}

export class AdminApi {
  private readonly api: ApiClient
  constructor(api: ApiClient) {
    this.api = api
  }

  me = () => this.get<Me>('/me')
  users = (includeInactive = false) => this.get<UserSummary[]>(includeInactive ? '/users?includeInactive=true' : '/users')
  permissions = () => this.get<PermissionInfo[]>('/permissions')
  createRole = (role: RoleInput) => this.post('/roles', role)
  updateRole = (id: string, role: RoleInput) => this.send('PUT', `/roles/${id}`, role)
  deleteRole = (id: string) => this.send('DELETE', `/roles/${id}`)
  roles = () => this.get<Role[]>('/roles')
  devices = (status?: DeviceStatus, platform?: string, q?: string) => {
    const query = new URLSearchParams()
    if (status) query.set('status', status)
    if (platform) query.set('platform', platform)
    if (q?.trim()) query.set('q', q.trim())
    const text = query.toString()
    return this.get<Device[]>(text ? `/devices?${text}` : '/devices')
  }
  setDeviceLabel = (id: string, label: string | null) => this.send('PUT', `/devices/${id}/label`, { label })
  deleteDevice = (id: string) => this.send('DELETE', `/devices/${id}`)
  approveDevice = (id: string) => this.post(`/devices/${id}/approve`)
  blockDevice = (id: string) => this.post(`/devices/${id}/block`)
  killSessions = (userId: string) => this.post(`/users/${userId}/sessions/revoke`)
  assignRole = (userId: string, roleId: string) => this.post(`/users/${userId}/roles/${roleId}`)
  createUser = (user: { email: string; password: string; roleId: string; phone?: string }) => this.post('/users', user)
  setUserCity = (userId: string, city: string | null) => this.send('PUT', `/users/${userId}/city`, { city })
  setUserPhone = (userId: string, phone: string | null) => this.send('PUT', `/users/${userId}/phone`, { phone })
  removeUserRole = (userId: string, roleId: string) => this.send('DELETE', `/users/${userId}/roles/${roleId}`)
  changeOwnPassword = (currentPassword: string, newPassword: string) => this.send('PUT', '/me/password', { currentPassword, newPassword })
  changeUserEmail = (userId: string, email: string) => this.send('PUT', `/users/${userId}/email`, { email })
  setUserPassword = (userId: string, password: string) => this.send('PUT', `/users/${userId}/password`, { password })
  deactivateUser = (userId: string) => this.post(`/users/${userId}/deactivate`)
  unlockUser = (userId: string) => this.post(`/users/${userId}/unlock`)
  activateUser = (userId: string) => this.post(`/users/${userId}/activate`)
  customers = (after?: Customer, archived = false, search = '', filters?: CustomerFilters) =>
    this.get<Customer[]>(
      `/customers?limit=100${archived ? '&archived=true' : ''}${search ? `&q=${encodeURIComponent(search)}` : ''}${customerFilterQuery(filters)}` +
        (after ? `&cursorCreatedAt=${encodeURIComponent(after.createdAt)}&cursorId=${after.id}` : ''),
    )
  setCustomerDoctor = (id: string, doctor: CustomerDoctor) => this.send('PUT', `/customers/${id}/doctor`, doctor)
  setCustomerContact = (id: string, contact: { contactName: string | null; phone2: string | null; notes: string | null }) => this.send('PUT', `/customers/${id}/contact`, contact)
  // The new customer's id. The server gives it the region of the user and lets it wait for approval when it is outside that region.
  createCustomer = (customer: { type: string; code: string; name: string }) => this.postJson<string>('/customers', customer)
  editCustomer = (id: string, details: { type: string; code: string; name: string }) => this.send('PUT', `/customers/${id}`, details)
  // A position placed by a person on the map (source "manual"); the server checks customers.location.write and the customer's area, and audits it.
  setCustomerLocation = (id: string, latitude: number, longitude: number) => this.send('PUT', `/customers/${id}/location`, { latitude, longitude, source: 'manual' })
  archiveCustomer = (id: string) => this.post(`/customers/${id}/archive`)
  restoreCustomer = (id: string) => this.post(`/customers/${id}/restore`)
  customerApprovals = () => this.get<Customer[]>('/customer-approvals')
  decideCustomer = (id: string, decision: 'approve' | 'reject', note: string) =>
    this.post(`/customers/${id}/approval`, { decision, note: note || null })

  visitPlan = (date: string, assignedUserId?: string) =>
    this.get<PlannedVisit[]>(`/visit-plan?scheduleDate=${date}${assignedUserId ? `&assignedUserId=${assignedUserId}` : ''}`)
  // Plan from places (step 1.24): the list first, then the visits for the customers that were chosen.
  previewPlan = (request: PlanRequest) => this.postJson<PlanPreview>('/visit-plan/preview', request)
  // Plan templates (step 5.8): save a week of visits as a pattern and apply it to the coming weeks.
  planTemplates = (assignedUserId: string) => this.get<PlanTemplate[]>(`/visit-plan/templates?assignedUserId=${assignedUserId}`)
  savePlanTemplate = (name: string, weekStart: string, assignedUserId: string) => this.post('/visit-plan/templates', { name, weekStart, assignedUserId })
  deletePlanTemplate = (id: string) => this.send('DELETE', `/visit-plan/templates/${id}`)
  applyPlanTemplate = (id: string, startDate: string, weeks: number) =>
    this.postJson<{ created: number; skipped: number; days: number }>(`/visit-plan/templates/${id}/apply`, { startDate, weeks })
  generatePlan = (request: PlanRequest) => this.postJson<PlanGenerated>('/visit-plan/generate', request)
  // Priority a manager gives customers: by ids or every customer under a place (step 1.26). Returns how many changed.
  setCustomerPriority = async (request: PriorityRequest): Promise<{ updated: number }> => {
    const response = await this.api.request('/customers/priority', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) })
    if (!response.ok) throw await toError(response)
    return (await response.json()) as { updated: number }
  }
  // Give customers to another user: the ticked ones, or everything one user owns (step 5.28). `skipped` = in the request but not changed (not in the area, archived, already his, or a type he may not hold).
  setCustomerOwner = async (request: { ownerUserId: string; customerIds?: string[]; fromUserId?: string }): Promise<{ updated: number; skipped: number }> => {
    const response = await this.api.request('/customers/owner', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) })
    if (!response.ok) throw await toError(response)
    return (await response.json()) as { updated: number; skipped: number }
  }
  // Products and prices (step 2.1).
  products = (includeInactive: boolean, search = '') =>
    this.get<Product[]>(`/products?${includeInactive ? 'includeInactive=true&' : ''}${search ? `q=${encodeURIComponent(search)}` : ''}`)
  // Returns the id of the new product (empty when the server sent no body), so the photo and details can be saved at once.
  createProduct = async (product: ProductInput): Promise<{ id?: string }> => {
    const response = await this.api.request('/products', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(product) })
    if (!response.ok) throw await toError(response)
    try {
      return (await response.json()) as { id?: string }
    } catch {
      return {}
    }
  }
  productPhotoUrl = (key: string) => this.api.publicUrl(`/product-photos/${key}`)
  setCityHidePrices = (id: string, hidePrices: boolean) => this.send('PUT', `/places/${id}/hide-prices`, { hidePrices })
  setRegionHidePrices = (id: string, hidePrices: boolean) => this.send('PUT', `/regions/${id}/hide-prices`, { hidePrices })
  setProductPhoto = async (id: string, file: Blob) => {
    const response = await this.api.request(`/products/${id}/photo`, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file })
    if (!response.ok) throw await toError(response)
  }
  removeProductPhoto = (id: string) => this.send('DELETE', `/products/${id}/photo`)
  setProductDetails = (id: string, details: ProductDetails) => this.send('PUT', `/products/${id}/details`, details)
  updateProduct = (id: string, product: ProductInput) => this.send('PUT', `/products/${id}`, product)
  cityPrices = (productId: string) => this.get<CityPrice[]>(`/products/${productId}/city-prices`)
  createCityPrice = (productId: string, rule: { cityId: string; price: number; validFrom: string | null; validTo: string | null }) =>
    this.post(`/products/${productId}/city-prices`, rule)
  endCityPrice = (id: string, validTo: string) => this.post(`/city-prices/${id}/end`, { validTo })
  discounts = (customerId: string) => this.get<CustomerDiscount[]>(`/customers/${customerId}/discounts`)
  createDiscount = (customerId: string, discount: { productId: string | null; kind: 'percent' | 'amount'; value: number; validFrom: string | null; validTo: string | null }) =>
    this.post(`/customers/${customerId}/discounts`, discount)
  endDiscount = (id: string, validTo: string) => this.post(`/discounts/${id}/end`, { validTo })
  customerPrices = (customerId: string, date: string) => this.get<EffectivePrice[]>(`/customers/${customerId}/prices?date=${date}`)
  // Warehouses and orders (step 2.2). The server prices every order line; no price is ever sent.
  warehouses = (includeInactive = false) => this.get<Warehouse[]>(`/warehouses${includeInactive ? '?includeInactive=true' : ''}`)
  // City, address and phone are sent only when they are set (the server clears what a PUT leaves out).
  createWarehouse = (code: string, name: string, kind: 'company' | 'wholesaler' = 'company', place: WarehousePlace = {}) =>
    this.post('/warehouses', { code, name, ...(kind === 'company' ? {} : { kind }), ...placeBody(place) })
  updateWarehouse = (id: string, name: string, status: 'active' | 'inactive', place: WarehousePlace = {}, intakePolicy?: 'manager_approval' | 'require_batch') =>
    this.send('PUT', `/warehouses/${id}`, { name, status, ...placeBody(place), ...(intakePolicy ? { intakePolicy } : {}) })
  // Transfers of goods between warehouses (step 5.60): send, then the receiver confirms what arrived; the sender may cancel until then.
  transfers = (status = '') => this.get<Transfer[]>(`/transfers${status ? `?status=${status}` : ''}`)
  // The active company warehouses goods can be sent to (a warehouse worker may not read the warehouse list).
  transferWarehouses = () => this.get<{ id: string; code: string; name: string; cityName: string | null }[]>('/transfers/warehouses')
  createTransfer = (input: { fromWarehouseId: string; toWarehouseId: string; note: string | null; items: { productId: string; quantity: number; bucket: 'sellable' | 'damaged' }[] }) =>
    this.post('/transfers', { ...input, clientRef: crypto.randomUUID() })
  receiveTransfer = (id: string, lines: { lineNo: number; receivedQuantity: number }[], note: string | null) => this.send('POST', `/transfers/${id}/receive`, { note, lines })
  cancelTransfer = (id: string, note: string | null) => this.send('POST', `/transfers/${id}/cancel`, { note })
  // Step 5.59: the cities a sales person works in (empty = all warehouses are offered), and the warehouses an order may go to.
  userCities = (userId: string) => this.get<string[]>(`/users/${userId}/cities`)
  setUserCities = (userId: string, cityIds: string[]) => this.send('PUT', `/users/${userId}/cities`, { cityIds })
  // Step 5.67: with a customer, the warehouse of his city comes first (isDefault) and is the only company warehouse unless the user has orders.anywarehouse.
  warehousesForOrder = (customerId?: string) => this.get<Warehouse[]>(customerId ? `/warehouses/for-order?customerId=${customerId}` : '/warehouses/for-order')
  // Which warehouse serves which city, and the cities of one warehouse (a city has one warehouse; it moves here from the one that had it).
  cityWarehouses = () => this.get<CityWarehouse[]>('/city-warehouses')
  setWarehouseCities = (warehouseId: string, cityIds: string[]) => this.send('PUT', `/warehouses/${warehouseId}/cities`, { cityIds })
  // Stock per warehouse and product (the managers: all warehouses; a warehouse worker: his own).
  warehouseStock = () => this.get<WarehouseStockRow[]>('/warehouses/stock')
  setWarehouseStock = (warehouseId: string, productId: string, quantity: number) => this.send('PUT', `/warehouses/${warehouseId}/stock/${productId}`, { quantity })
  // Damaged and expired goods held apart in a warehouse (step 5.56): write sellable stock off into them, or set their figure after the goods were thrown away.
  writeOffStock = (warehouseId: string, productId: string, quantity: number, reason: 'expired' | 'damaged', note: string | null) =>
    this.post(`/warehouses/${warehouseId}/stock/${productId}/write-off`, { quantity, reason, note })
  setDamagedStock = (warehouseId: string, productId: string, quantity: number) => this.send('PUT', `/warehouses/${warehouseId}/damaged/${productId}`, { quantity })
  orders = (before?: Order, filter: OrderFilter & { status?: string } = {}) =>
    this.get<Order[]>(`/orders?limit=50${orderQuery(filter)}${before ? `&before=${encodeURIComponent(before.createdAt)}&beforeId=${before.id}` : ''}`)
  // Step 5.168: how many orders of the same filter are in each status, and the people to choose from.
  orderCounts = (filter: OrderFilter = {}) => this.get<OrderCounts>(`/orders/counts?${orderQuery(filter).slice(1)}`)
  findOrders = (q: string) => this.get<Order[]>(`/orders?limit=5${orderQuery({ q })}`)
  order = (id: string) => this.get<Order>(`/orders/${id}`)
  // Plan step 5.104: orders delivered short or not delivered in the last N days (warehouse officer: own warehouses; managers: their scope).
  deliveryIssues = (days = 30) => this.get<Order[]>(`/orders/delivery-issues?days=${days}`)
  // Plan step 5.105: the orders as CSV (opens in Excel); empty filter values are left out.
  exportOrders = async (filter: Record<string, string>): Promise<string> => {
    const query = Object.entries(filter).filter(([, v]) => v !== '').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    const response = await this.api.request(`/orders/export${query ? `?${query}` : ''}`)
    if (!response.ok) throw await toError(response)
    return response.text()
  }
  createOrder = (order: NewOrderInput) => this.postJson<CreatedOrder>('/orders', order)
  cancelOrder = (id: string, reason: string) => this.post(`/orders/${id}/cancel`, { reason })
  // Payments (step 2.5): a visitor's payment is "collected" until the finance manager confirms it.
  payments = (status: string, before?: Payment) =>
    this.get<Payment[]>(`/payments?limit=50${status ? `&status=${status}` : ''}${before ? `&before=${encodeURIComponent(before.createdAt)}&beforeId=${before.id}` : ''}`)
  payment = (id: string) => this.get<Payment>(`/payments/${id}`)
  recordPayment = (payment: NewPaymentInput) => this.postJson<{ id: string; number: string; status: string; replayed: boolean }>('/payments', payment)
  confirmPayment = (id: string) => this.post(`/payments/${id}/confirm`)
  voidPayment = (id: string, reason: string) => this.post(`/payments/${id}/void`, { reason })
  correctPayment = (id: string, fix: { orderId: string | null; method: string; currency: string; amount: number; reference: string | null; note: string | null; reason: string }) =>
    this.post(`/payments/${id}/correct`, fix)
  customerBalance = (customerId: string) => this.get<CustomerBalance>(`/customers/${customerId}/balance`)
  // from and to are Iraq days (yyyy-mm-dd); without them the report has no opening.
  warehouseMovements = (from: string, to: string) => {
    const query = new URLSearchParams(Object.entries({ from, to }).filter(([, value]) => value !== ''))
    return this.get<StockMovementRow[]>(`/warehouses/movements${query.size > 0 ? `?${query}` : ''}`)
  }
  // Step 5.136: cash and credit sales, money received and paid back, per Iraq day and currency (from and to are yyyy-mm-dd).
  dailyCash = (from: string, to: string) => this.get<DailyCashRow[]>(`/reports/daily-cash?${new URLSearchParams({ from, to })}`)
  // Step 5.135: batches that expire within the days (default 90 on the server); expired ones have a negative daysLeft.
  expiringBatches = (days: number) => this.get<ExpiringBatchRow[]>(`/warehouses/expiring?days=${days}`)
  // Step 5.140c: which products track expiry, and switching it.
  expiryFlags = () => this.get<ExpiryFlag[]>('/products/expiry-flags')
  setTracksExpiry = (productId: string, tracksExpiry: boolean) => this.send('PUT', `/products/${productId}/tracks-expiry`, { tracksExpiry })
  customerStatement = (customerId: string) => this.get<CustomerStatement>(`/customers/${customerId}/statement`)
  // The specialised visit form of a visit (step 2.7); 404 when the rep has not filled one.
  visitDetails = (visitId: string) => this.get<VisitDetails>(`/visits/${visitId}/report/details`)
  // Follow-ups (step 2.8): a reminder for a customer with a due day and one responsible user.
  followUps = (status: string, overdueOnly: boolean) =>
    this.get<FollowUp[]>(`/followups?limit=200${status ? `&status=${status}` : ''}${overdueOnly ? '&overdue=true' : ''}`)
  createFollowUp = (followUp: { customerId: string; subject: string; dueDate: string; assigneeId: string | null; clientRef: string }) => this.post('/followups', followUp)
  editFollowUp = (id: string, subject: string, dueDate: string) => this.send('PUT', `/followups/${id}`, { subject, dueDate })
  cancelFollowUp = (id: string, reason: string) => this.post(`/followups/${id}/cancel`, { reason })
  reassignFollowUp = (id: string, assigneeId: string) => this.post(`/followups/${id}/reassign`, { assigneeId })
  // Alerts (step 2.9): operational and security alerts; new -> seen -> handled with a note. scan() looks for new ones now.
  alerts = (category: string, status: string) => this.get<Alert[]>(`/alerts?limit=200${category ? `&category=${category}` : ''}${status ? `&status=${status}` : ''}`)
  shiftAlertSettings = () => this.get<ShiftAlertSettings>('/settings/shift-alerts')
  setShiftAlertSettings = (settings: ShiftAlertSettings) => this.send('PUT', '/settings/shift-alerts', settings)
  accountingSettings = () => this.get<AccountingSettings>('/accounting/settings')
  saveAccountingCompany = (company: Omit<AccountingCompany, 'baseCurrency'>) => this.send('PUT', '/accounting/company', company)
  exchangeRates = (before?: number) => this.get<ExchangeRate[]>(`/accounting/exchange-rates?limit=20${before ? `&before=${before}` : ''}`)
  addExchangeRate = (date: string, rate: number, note: string | null) => this.postJson<{ id: number }>('/accounting/exchange-rates', { date, rate, note })
  fiscalPeriods = (year: number) => this.get<FiscalPeriod[]>(`/accounting/periods?year=${year}`)
  createFiscalYear = (year: number) => this.post('/accounting/fiscal-years', { year })
  setPeriod = (id: string, closed: boolean, reason: string) => this.post(`/accounting/periods/${id}/${closed ? 'close' : 'reopen'}`, { reason })
  periodEvents = (year: number) => this.get<PeriodEvent[]>(`/accounting/period-events?year=${year}`)
  accountLedger = (accountId: string, from: string, to: string, after?: number) =>
    this.get<AccountLedger>(`/accounting/ledger?accountId=${accountId}&from=${from}&to=${to}&limit=${ledgerPageSize}${after ? `&after=${after}` : ''}`)
  receivablesAgeing = () => this.get<Ageing>('/reports/receivables-ageing')
  profitability = (from: string, to: string, by: ProfitGroup) => this.get<Profitability>(`/reports/profitability?from=${from}&to=${to}&by=${by}`)
  profitLoss = (from: string, to: string) => this.get<ProfitLoss>(`/reports/profit-loss?from=${from}&to=${to}`)
  balanceSheet = (day: string) => this.get<BalanceSheet>(`/reports/balance-sheet?day=${day}`)
  cashFlow = (from: string, to: string) => this.get<CashFlowStatement>(`/reports/cash-flow?from=${from}&to=${to}`)
  periodClosing = (id: string) => this.get<PeriodClosing>(`/accounting/periods/${id}/closing`)
  trialBalance = (from: string, to: string) => this.get<TrialBalanceReport>(`/reports/trial-balance?from=${from}&to=${to}`)
  openingPreview = (money: MoneyBalance[]) => this.postJson<OpeningReport>('/accounting/opening/preview', { money })
  startAccounting = (money: MoneyBalance[]) => this.post('/accounting/opening/start', { money })
  stopAccounting = (reason: string) => this.post('/accounting/opening/stop', { reason })
  integrity = () => this.get<Integrity>('/accounting/integrity')
  expenses = (filter: { from?: string; to?: string; accountId?: string; before?: number }) =>
    this.get<Expense[]>(`/accounting/expenses?${new URLSearchParams(Object.entries(filter).flatMap(([k, v]) => (v ? [[k, String(v)]] : [])))}`)
  createExpense = (expense: { id: string; date: string; accountId: string; moneyAccountId: string; amount: number; receiptNumber: string | null; note: string | null }) => this.post('/accounting/expenses', expense)
  reverseExpense = (id: string, back: { id: string; date: string; reason: string }) => this.post(`/accounting/expenses/${id}/reverse`, back)
  reconciliations = () => this.get<Reconciliation[]>('/accounting/reconciliations')
  openStatement = (accountId: string, date: string) => this.get<OpenStatement>(`/accounting/reconciliations/open?accountId=${accountId}&date=${date}`)
  reconciledLines = (id: string) => this.get<StatementEntry[]>(`/accounting/reconciliations/${id}/lines`)
  reconcile = (statement: { id: string; accountId: string; date: string; balance: number; note: string | null; lines: { entryId: string; lineNo: number }[] }) => this.post('/accounting/reconciliations', statement)
  cancelReconciliation = (id: string, reason: string) => this.post(`/accounting/reconciliations/${id}/cancel`, { reason })
  supplierOpening = (id: string, currency: string, amount: number) => this.send('PUT', `/suppliers/${id}/opening`, { currency, amount })
  moneyAccounts = () => this.get<MoneyAccount[]>('/accounting/money-accounts')
  createMoneyAccount = (account: Pick<MoneyAccount, 'id' | 'kind' | 'name' | 'institution' | 'accountNumber' | 'currency'>) => this.post('/accounting/money-accounts', account)
  updateMoneyAccount = (id: string, account: Pick<MoneyAccount, 'name' | 'institution' | 'accountNumber' | 'isActive'>) => this.send('PUT', `/accounting/money-accounts/${id}`, account)
  moneyDefaults = () => this.get<MoneyDefault[]>('/accounting/money-defaults')
  setMoneyDefault = (method: string, currency: string, accountId: string | null) => this.send('PUT', '/accounting/money-defaults', { method, currency, accountId })
  moneyTransfers = (before?: number) => this.get<MoneyTransfer[]>(`/accounting/money-transfers?limit=50${before ? `&before=${before}` : ''}`)
  moveMoney = (transfer: { id: string; date: string; fromAccountId: string; toAccountId: string; amountOut: number; amountIn: number; note: string | null }) => this.post('/accounting/money-transfers', transfer)
  moveMoneyBack = (transferId: string, back: { id: string; date: string; reason: string }) => this.post(`/accounting/money-transfers/${transferId}/reverse`, back)
  purchasingSummary = () => this.get<PurchasingSummary>('/purchasing/summary')
  purchasingOptions = () => this.get<PurchasingOptions>('/purchasing/options')
  payables = () => this.get<Payables[]>('/purchasing/payables')
  suppliers = () => this.get<Supplier[]>('/suppliers')
  saveSupplier = ({ id, ...rest }: SupplierInput, isNew: boolean) => (isNew ? this.post('/suppliers', { id, ...rest }) : this.send('PUT', `/suppliers/${id}`, rest))
  supplierStatement = (id: string) => this.get<SupplierLine[]>(`/suppliers/${id}/statement`)
  purchaseOrders = (filter: { status?: string; supplierId?: string; q?: string } = {}, before?: number) => this.get<PurchaseOrder[]>(`/purchase-orders${listQuery({ ...filter, before })}`)
  purchaseOrder = (id: string) => this.get<PurchaseOrderDetail>(`/purchase-orders/${id}`)
  savePurchaseOrder = (order: PurchaseOrderInput) => this.send('PUT', '/purchase-orders', order)
  setPurchaseStatus = (id: string, status: PurchaseStatus, note: string | null, version: number) => this.post(`/purchase-orders/${id}/status`, { status, note, version })
  changePurchaseQuantity = (id: string, itemId: string, quantity: number, reason: string) => this.post(`/purchase-orders/${id}/items/${itemId}/quantity`, { quantity, reason })
  goodsReceipts = (filter: { orderId?: string; supplierId?: string } = {}, before?: number) => this.get<GoodsReceipt[]>(`/goods-receipts${listQuery({ ...filter, before })}`)
  goodsReceipt = (id: string) => this.get<{ receipt: GoodsReceipt; items: GoodsReceiptItem[] }>(`/goods-receipts/${id}`)
  receiveGoods = (receipt: GoodsReceiptInput) => this.post('/goods-receipts', receipt)
  billableGoods = (supplierId: string) => this.get<BillableItem[]>(`/supplier-bills/billable?supplierId=${supplierId}`)
  supplierBills = (filter: { supplierId?: string; open?: boolean } = {}, before?: number) => this.get<SupplierBill[]>(`/supplier-bills${listQuery({ ...filter, before })}`)
  supplierBill = (id: string) => this.get<SupplierBillDetail>(`/supplier-bills/${id}`)
  createSupplierBill = (bill: SupplierBillInput) => this.post('/supplier-bills', bill)
  supplierPayments = (filter: { supplierId?: string; status?: string } = {}, before?: number) => this.get<SupplierPayment[]>(`/supplier-payments${listQuery({ ...filter, before })}`)
  createSupplierPayment = (payment: SupplierPaymentInput) => this.post('/supplier-payments', payment)
  customerCredit = (customerId: string) => this.get<CustomerCredit>(`/customers/${customerId}/credit`)
  setCustomerCredit = (customerId: string, terms: { limitIqd: number | null; limitUsd: number | null; paymentDays: number | null }) => this.send('PUT', `/customers/${customerId}/credit`, terms)
  approvals = (filter: { status?: string; kind?: string } = {}, before?: number) => this.get<Approval[]>(`/approvals${listQuery({ ...filter, before })}`)
  workApprovals = (filter: { status?: string; kind?: string; orderId?: string } = {}, before?: number) => this.get<WorkRequest[]>(`/work-approvals${listQuery({ ...filter, before })}`)
  askWorkApproval = (request: NewWorkRequest) => this.post('/work-approvals', request)
  decideWorkApproval = (id: string, decision: 'approved' | 'rejected', note: string | null) => this.post(`/work-approvals/${id}/decision`, { decision, note })
  cancelWorkApproval = (id: string) => this.post(`/work-approvals/${id}/cancel`, {})
  workRules = () => this.get<WorkRulesState>('/work-approval-rules')
  setWorkRule = (kind: WorkKind, rule: { required: boolean; above: number | null; roleIds: string[] }) => this.send('PUT', `/work-approval-rules/${kind}`, rule)
  setPlannedStart = (month: string | null) => this.send('PUT', '/accounting/planned-start', { month })
  cheques = (filter: { direction?: string; status?: string; q?: string } = {}, before?: number) => this.get<Cheque[]>(`/accounting/cheques${listQuery({ ...filter, before })}`)
  cheque = (id: string) => this.get<ChequeDetail>(`/accounting/cheques/${id}`)
  chequeSums = () => this.get<ChequeSum[]>('/accounting/cheques/sums')
  addCheque = (cheque: { id: string; direction: 'received' | 'given'; partyId: string; bank: string; chequeNumber: string; currency: string; amount: number; dueDate: string; note: string | null }) => this.post('/accounting/cheques', cheque)
  moveCheque = (id: string, step: { id: string; status: ChequeStatus; accountId: string | null; note: string | null }) => this.post(`/accounting/cheques/${id}/steps`, step)
  documentTemplates = () => this.get<{ templates: DocumentTemplate[]; mayChange: boolean }>('/documents/templates')
  setDocumentTemplate = (template: DocumentTemplate) => this.send('PUT', `/documents/templates/${template.kind}`, template)
  documentChecks = (kind: PaperKind, recordIds: string[]) => this.postJson<{ recordId: string; token: string }[]>('/documents/checks', { kind, recordIds })
  documentShares = (before?: number) => this.get<DocumentShare[]>(`/documents/shares${listQuery({ before })}`)
  shareDocument = (share: { id: string; kind: PaperKind; recordId: string; channel: SentChannel; sentTo: string | null; days: number; paper: SentPaper }) => this.postJson<{ token: string; expiresAt: string }>('/documents/shares', share)
  closeDocumentShare = (id: string) => this.post(`/documents/shares/${id}/close`)
  approvalSummary = () => this.get<ApprovalSummary>('/approvals/summary')
  decideApproval = (id: string, decision: 'approved' | 'rejected', note: string | null) => this.post(`/approvals/${id}/decision`, { decision, note })
  approvalRules = () => this.get<ApprovalRules>('/approval-rules')
  setApprovalRule = (kind: ApprovalKind, rule: { secondLevel: boolean; aboveIqd: number | null }) => this.send('PUT', `/approval-rules/${kind}`, rule)
  decideSupplierPayment = (id: string, status: 'approved' | 'rejected' | 'cancelled', note: string | null) => this.post(`/supplier-payments/${id}/decision`, { status, note })
  returnableGoods = (receiptId: string) => this.get<ReturnableItem[]>(`/goods-receipts/${receiptId}/returnable`)
  supplierReturns = (filter: { supplierId?: string } = {}, before?: number) => this.get<SupplierReturn[]>(`/supplier-returns${listQuery({ ...filter, before })}`)
  supplierReturn = (id: string) => this.get<{ return: SupplierReturn; items: SupplierReturnItem[] }>(`/supplier-returns/${id}`)
  createSupplierReturn = (goods: SupplierReturnInput) => this.post('/supplier-returns', goods)
  reversePurchasing = (kind: 'goods-receipts' | 'supplier-bills' | 'supplier-payments' | 'supplier-returns', id: string, back: ReverseInput) => this.post(`/${kind}/${id}/reverse`, back)
  productCosts = (missing = false) => this.get<ProductCost[]>(`/product-costs${missing ? '?missing=true' : ''}`)
  productCostEvents = (productId: string) => this.get<ProductCostEvent[]>(`/product-costs/${productId}/events`)
  setProductCosts = (request: { dryRun: boolean; currency: string; note: string | null; rows: { code: string; cost: number }[] }) => this.postJson<CostRow[]>('/product-costs', request)
  stockValue = () => this.get<StockValue>('/reports/stock-value')
  glAccounts = () => this.get<GlAccount[]>('/accounting/accounts')
  createGlAccount = (account: { code: string; name: string; parentId: string; isGroup: boolean; currency: string | null }) => this.postJson<{ id: string }>('/accounting/accounts', account)
  updateGlAccount = (id: string, name: string | null, isActive: boolean) => this.send('PUT', `/accounting/accounts/${id}`, { name, isActive })
  exchangeRateOn = (date: string) => this.get<{ date: string; rate: number | null }>(`/accounting/exchange-rates/on?date=${date}`)
  journalDrafts = () => this.get<JournalDraft[]>('/accounting/journal-drafts')
  saveJournalDraft = (draft: { id: string; date: string; description: string | null; reference: string | null; lines: JournalDraftLine[]; version: number | null }) =>
    this.sendJson<{ id: string; version: number }>('PUT', '/accounting/journal-drafts', draft)
  deleteJournalDraft = (id: string) => this.send('DELETE', `/accounting/journal-drafts/${id}`)
  postJournalDraft = (id: string, version: number) => this.postJson<{ id: string; number: string }>(`/accounting/journal-drafts/${id}/post`, { version })
  journals = (filter: { from: string; to: string; q: string }, before?: number) => {
    const query = new URLSearchParams({ limit: String(journalPageSize) })
    for (const [key, value] of Object.entries(filter)) if (value.trim()) query.set(key, value.trim())
    if (before) query.set('before', String(before))
    return this.get<JournalEntry[]>(`/accounting/journals?${query}`)
  }
  journal = (id: string) => this.get<JournalDetail>(`/accounting/journals/${id}`)
  reverseJournal = (id: string, date: string, reason: string) => this.postJson<{ id: string; number: string }>(`/accounting/journals/${id}/reverse`, { date, reason })
  alertCount = async () => (await this.get<{ new: number }>('/alerts/count')).new
  seeAlert = (id: string) => this.post(`/alerts/${id}/seen`)
  handleAlert = (id: string, note: string, outcome: string | null = null) => this.post(`/alerts/${id}/handle`, { note, outcome })
  scanAlerts = () => this.postJson<{ created: number }>('/alerts/scan', {})
  // Pharma samples (step 2.6): reps record them in the app; managers read and void with a reason.
  samples = (before?: Sample) =>
    this.get<Sample[]>(before ? `/samples?limit=50&before=${encodeURIComponent(before.createdAt)}&beforeId=${before.id}` : '/samples?limit=50')
  recordSample = (sample: { customerId: string; productId: string; quantity: number; recipientName: string | null; batchNumber: string | null; expiryDate: string | null; note: string | null; clientRef: string }) =>
    this.post('/samples', sample)
  voidSample = (id: string, reason: string) => this.post(`/samples/${id}/void`, { reason })
  // Warehouse staff and warehouse work (step 2.3).
  warehouseStaff = (warehouseId: string) => this.get<StaffMember[]>(`/warehouses/${warehouseId}/staff`)
  addWarehouseStaff = (warehouseId: string, userId: string) => this.post(`/warehouses/${warehouseId}/staff`, { userId })
  removeWarehouseStaff = (warehouseId: string, userId: string) => this.send('DELETE', `/warehouses/${warehouseId}/staff/${userId}`)
  warehouseOrders = (status: string, before?: Order) =>
    this.get<Order[]>(`/warehouse/orders?limit=50${status ? `&status=${status}` : ''}${before ? `&before=${encodeURIComponent(before.createdAt)}&beforeId=${before.id}` : ''}`)
  warehouseOrder = (id: string) => this.get<Order>(`/warehouse/orders/${id}`)
  startPreparing = (id: string) => this.post(`/warehouse/orders/${id}/start`)
  markReady = (id: string, lines: { lineNo: number; quantity: number; reason?: string | null }[]) => this.post(`/warehouse/orders/${id}/ready`, { lines })
  handOver = (id: string, driverId: string, approveUnbatched = false) => this.post(`/warehouse/orders/${id}/handover`, approveUnbatched ? { driverId, approveUnbatched } : { driverId })
  // Step 5.103: check an order and fix the bonus of each line and the percentage discount (orders.finalize), while it is placed or preparing.
  finalizeOrder = (id: string, discountPercent: number, lines: { lineNo: number; bonus: number; batchNumber: string; expiryDate: string }[], paymentType: 'cash' | 'credit') =>
    this.post(`/orders/${id}/finalize`, { discountPercent, lines, paymentType })
  // The signed-in driver's own open orders (step 2.4; the phone app uses the same routes).
  deliveries = () => this.get<Order[]>('/deliveries?limit=50')
  delivery = (id: string) => this.get<Order>(`/deliveries/${id}`)
  // The public card of the company; only its name is read here.
  companyCard = (code: string) => this.get<{ name: string }>(`/company-config/${encodeURIComponent(code.toLowerCase())}`)
  drivers = () => this.get<Driver[]>('/warehouse/drivers')
  // Marketing messages (step 5.7): nothing is sent by the server; the user opens each WhatsApp chat and presses "sent".
  marketingTemplates = (includeInactive = false) => this.get<MarketingTemplate[]>(`/marketing/templates${includeInactive ? '?includeInactive=true' : ''}`)
  createMarketingTemplate = (name: string, body: string, whatsAppName: string | null = null, whatsAppLanguage: string | null = null) =>
    this.post('/marketing/templates', { name, body, whatsAppName, whatsAppLanguage })
  updateMarketingTemplate = (t: MarketingTemplate, isActive: boolean) =>
    this.send('PUT', `/marketing/templates/${t.id}`, { name: t.name, body: t.body, isActive, whatsAppName: t.whatsAppName, whatsAppLanguage: t.whatsAppLanguage })
  marketingStatus = () => this.get<{ whatsAppApi: boolean }>('/marketing/status')
  whatsAppConsent = (customerId: string) => this.get<{ optIn: boolean; at: string | null }>(`/customers/${customerId}/whatsapp-consent`)
  setWhatsAppConsent = (customerId: string, optIn: boolean) => this.send('PUT', `/customers/${customerId}/whatsapp-consent`, { optIn })
  marketingCampaigns = () => this.get<MarketingCampaign[]>('/marketing/campaigns')
  createMarketingCampaign = (name: string, templateId: string, customerTypes: string[], delivery: 'manual' | 'api' = 'manual') =>
    this.postJson<{ id: string; queued: number; skippedNoPhone: number; skippedNoConsent: number }>('/marketing/campaigns', { name, templateId, customerTypes, delivery })
  marketingMessages = (campaignId: string) => this.get<MarketingMessage[]>(`/marketing/campaigns/${campaignId}/messages`)
  markMessageSent = (id: string) => this.post(`/marketing/messages/${id}/sent`)
  skipMessage = (id: string) => this.post(`/marketing/messages/${id}/skip`)
  // Orders of the wholesalers (step 5.6): no preparation and no driver, only "dispatched".
  wholesalers = () => this.get<Wholesaler[]>('/wholesaler/warehouses')
  wholesalerOrders = (warehouseId: string, status: string) =>
    this.get<WholesalerOrder[]>(`/wholesaler/orders?limit=200${warehouseId ? `&warehouseId=${warehouseId}` : ''}${status ? `&status=${status}` : ''}`)
  wholesalerProducts = () => this.get<WholesalerProduct[]>('/wholesaler/products')
  dispatchOrder = (id: string, note: string | null = null) => this.post(`/wholesaler/orders/${id}/dispatch`, { note })
  createVisit = (visit: NewVisit) => this.post('/visits', visit)
  reassignVisit = (id: string, assignedUserId: string) => this.send('PUT', `/visits/${id}/assignee`, { assignedUserId })
  cancelVisit = (id: string, reason: string) => this.post(`/visits/${id}/cancel`, { reason })
  // The whole day of one assignee in the wanted order, and moving one visit to another day (step 1.23).
  reorderPlan = (scheduleDate: string, visitIds: string[], assignedUserId: string) =>
    this.send('PUT', '/visit-plan/order', { scheduleDate, visitIds, assignedUserId })
  postponeVisit = (id: string, scheduleDate: string, reason: string) =>
    this.post(`/visits/${id}/postpone`, { scheduleDate, reason: reason || null })
  visitWindows = (customerId: string) => this.get<VisitWindow[]>(`/customers/${customerId}/visit-windows`)
  setVisitWindows = (customerId: string, windows: VisitWindow[]) => this.send('PUT', `/customers/${customerId}/visit-windows`, { windows })
  // Places tree and customer profile (step 1.23-b). parentId null lists the cities.
  places = (parentId: string | null, includeInactive = false, search = '') =>
    this.get<Place[]>(
      `/places?limit=2000${parentId ? `&parentId=${parentId}` : '&kind=city'}${search ? `&q=${encodeURIComponent(search)}` : ''}${includeInactive ? '&includeInactive=true' : ''}`,
    )
  lapsedCustomers = (days: number) => this.get<LapsedCustomer[]>(`/customers/lapsed?days=${days}`)
  visitImpact = (from: string, to: string, days: number, regionId: string, teamId: string, customerType: string) =>
    this.get<VisitImpact>(`/reports/visit-impact?from=${from}&to=${to}&days=${days}${regionId ? `&regionId=${regionId}` : ''}${teamId ? `&teamId=${teamId}` : ''}${customerType ? `&customerType=${encodeURIComponent(customerType)}` : ''}`)
  visitList = (query: Record<string, string>) =>
    this.get<VisitList>(`/reports/visits?${new URLSearchParams(Object.entries(query).filter(([, value]) => value !== ''))}`)
  visitCounts = (from: string, to: string, regionId: string, teamId: string, customerType: string) =>
    this.get<VisitCounts>(`/reports/visit-counts?from=${from}&to=${to}${regionId ? `&regionId=${regionId}` : ''}${teamId ? `&teamId=${teamId}` : ''}${customerType ? `&customerType=${encodeURIComponent(customerType)}` : ''}`)
  newCustomersReport = (from: string, to: string, userId: string, regionId: string, teamId: string) =>
    this.get<NewCustomersReport>(`/reports/new-customers?from=${from}-01&to=${to}-01${userId ? `&userId=${userId}` : ''}${regionId ? `&regionId=${regionId}` : ''}${teamId ? `&teamId=${teamId}` : ''}`)
  shortages = (days: number) => this.get<ShortageSummary>(`/shortages?days=${days}`)
  resolveShortage = (id: string) => this.post(`/shortages/${id}/resolve`)
  customerSegments = () => this.get<CustomerSegment[]>('/customers/segments')
  suggestedOrder = (customerId: string) => this.get<SuggestedOrder>(`/customers/${customerId}/suggested-order`)
  // Step 5.78: provinces (read with customers.read, written with places.manage) and the province of a city (null takes the city out of it).
  provinces = () => this.get<Province[]>('/provinces')
  createProvince = (names: PlaceNames) => this.post('/provinces', names)
  updateProvince = (id: string, names: PlaceNames) => this.send('PUT', `/provinces/${id}`, names)
  deleteProvince = (id: string) => this.send('DELETE', `/provinces/${id}`)
  setCityProvince = (cityId: string, provinceId: string | null) => this.send('PUT', `/places/${cityId}/province`, { provinceId })
  createPlace = (parentId: string | null, kind: PlaceKind, names: PlaceNames, provinceId?: string) => this.post('/places', { parentId, kind, ...names, ...(provinceId ? { provinceId } : {}) })
  updatePlace = (id: string, names: PlaceNames, status: 'active' | 'inactive', parentId: string | null = null) =>
    this.send('PUT', `/places/${id}`, { ...names, status, parentId })
  mergePlace = (id: string, intoPlaceId: string) => this.post(`/places/${id}/merge`, { intoPlaceId })
  // Doctor list import (step 5.9): dryRun only checks; any wrong row stops the whole import.
  importDoctors = (rows: DoctorImportRow[], dryRun: boolean) => this.postJson<DoctorImportResult>('/customers/import-doctors', { rows, dryRun })
  importCustomers = (rows: CustomerImportRow[], dryRun: boolean) => this.postJson<DoctorImportResult>('/customers/import', { rows, dryRun })
  importProducts = (rows: ProductImportRow[], dryRun: boolean) => this.postJson<ProductImportResult>('/products/import', { rows, dryRun })
  customerFigures = (customerIds: string[]) => this.postJson<CustomerFigures[]>('/customers/figures', { customerIds })
  phoneOwners = (phone: string, except?: string) => this.get<PhoneOwners>(`/customers/phone-owners?phone=${encodeURIComponent(phone)}${except ? `&except=${except}` : ''}`)
  orderDrafts = () => this.get<OrderDraft[]>('/order-drafts')
  saveOrderDraft = (id: string, customerId: string | null, body: OrderDraftBody) => this.send('PUT', `/order-drafts/${id}`, { customerId, body })
  deleteOrderDraft = (id: string) => this.send('DELETE', `/order-drafts/${id}`)
  savedViews = (page: string) => this.get<SavedView[]>(`/saved-views?page=${encodeURIComponent(page)}`)
  saveView = (id: string, page: string, name: string, filters: object) => this.send('PUT', `/saved-views/${id}`, { page, name, filters })
  deleteView = (id: string) => this.send('DELETE', `/saved-views/${id}`)
  notificationChoices = () => this.get<NotificationChoices>('/notifications/choices')
  setNotificationChoices = (muted: string[]) => this.send('PUT', '/notifications/choices', { muted })
  salesDetail = (filter: { from: string; to: string; currency: string; productId?: string; regionId?: string; teamId?: string; customerType?: string }) =>
    this.get<SalesDetail>(`/reports/sales-detail?${Object.entries(filter).filter(([, v]) => !!v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`)
  commissionRates = () => this.get<CommissionRate[]>('/commission-rates')
  setCommissionRate = (rate: { userId: string | null; basis: 'sales' | 'collected'; percent: number; validFrom: string }) => this.send('PUT', '/commission-rates', rate)
  commissions = (month: string) => this.get<CommissionReport>(`/reports/commissions?month=${month}`)
  driverStep = (id: string, step: 'pickup' | 'depart') => this.post(`/deliveries/${id}/${step}`, {})
  deliverOrder = (id: string, input: DeliverInput) => this.post(`/deliveries/${id}/deliver`, input)
  failDelivery = (id: string, reason: string) => this.post(`/deliveries/${id}/fail`, { reason })
  /** The signature of a delivery as a picture address, or null when none was taken. */
  signature = async (orderId: string): Promise<string | null> => {
    const response = await this.api.request(`/orders/${orderId}/signature`)
    if (response.status === 404) return null
    if (!response.ok) throw await toError(response)
    return URL.createObjectURL(await response.blob())
  }
  importPlaces = async (rows: ImportRow[]): Promise<ImportSummary> => {
    const response = await this.api.request('/places/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) })
    if (!response.ok) throw await toError(response)
    return (await response.json()) as ImportSummary
  }
  // The whole tree as text (CSV or JSON) for other projects.
  exportPlaces = async (format: 'csv' | 'json', includeInactive = false): Promise<string> => {
    const response = await this.api.request(`/places/export?format=${format}${includeInactive ? '&includeInactive=true' : ''}`)
    if (!response.ok) throw await toError(response)
    return response.text()
  }
  setCustomerProfile = (customerId: string, profile: CustomerProfile) => this.send('PUT', `/customers/${customerId}/profile`, profile)
  notifications = (unreadOnly = false) => this.get<Notification[]>(`/notifications?limit=200${unreadOnly ? '&unread=true' : ''}`)
  // A manager's message to staff (step 4.16): the app push and Telegram deliver it. Returns how many people it reached.
  sendMessage = (message: { message: string; userIds?: string[]; role?: string; regionId?: string; teamId?: string; everyone?: boolean }) =>
    this.postJson<{ recipients: number }>('/notifications/send', message)
  channels = () => this.get<ChannelStatus>('/channels')
  startTelegramLink = () => this.postJson<TelegramLink>('/channels/telegram/link', {})
  unlinkTelegram = () => this.post('/channels/telegram/unlink')
  unreadCount = async () => (await this.get<{ count: number }>('/notifications/unread-count')).count
  markRead = (id: string) => this.post(`/notifications/${id}/read`)
  markAllRead = () => this.post('/notifications/read-all')
  liveMap = () => this.get<LiveMapEntry[]>('/live-map')
  // KPI report (step 2.12): reports.read, only the users inside the reader's area.
  kpis = (from: string, to: string, regionId: string, teamId: string, customerType: string) =>
    this.get<KpiReport>(`/reports/kpis?from=${from}&to=${to}${regionId ? `&regionId=${regionId}` : ''}${teamId ? `&teamId=${teamId}` : ''}${customerType ? `&customerType=${encodeURIComponent(customerType)}` : ''}`)
  // Step 5.74: sales per warehouse or per city of the customer, with approved returns and net sales; the same filters and readers as the KPI report.
  salesReport = (from: string, to: string, by: 'warehouse' | 'city' | 'province', regionId: string, teamId: string, customerType: string) =>
    this.get<SalesReport>(`/reports/sales?from=${from}&to=${to}&by=${by}${regionId ? `&regionId=${regionId}` : ''}${teamId ? `&teamId=${teamId}` : ''}${customerType ? `&customerType=${encodeURIComponent(customerType)}` : ''}`)
  // KPIs of one month with the month before, last year's month and a 12-month trend (step 5.29). No userId = the caller's own; another user needs reports.read and the user in the caller's area.
  kpiCompare = (month: string, userId?: string) => this.get<KpiCompare>(`/reports/kpi-compare?month=${month}-01${userId ? `&userId=${userId}` : ''}`)
  // Feedback from the field (step 5.30): feedback.manage reads the feedback in its scope (newest first, 50 per page; `before` = the createdAt of the last one), answers it and sets the status.
  feedbackList = (filters: FeedbackFilters = {}, before?: string) =>
    this.get<Feedback[]>(
      `/feedback?limit=50${filters.status ? `&status=${filters.status}` : ''}${filters.kind ? `&kind=${filters.kind}` : ''}${filters.userId ? `&userId=${filters.userId}` : ''}${before ? `&before=${encodeURIComponent(before)}` : ''}`,
    )
  replyFeedback = (id: string, body: string) => this.post(`/feedback/${id}/replies`, { body })
  setFeedbackStatus = (id: string, status: FeedbackStatus) => this.send('PUT', `/feedback/${id}/status`, { status })
  // A photo needs the sign-in, so it is fetched with it and shown from a local address (the page revokes it when it is done).
  feedbackPhotoUrl = async (id: string, photoId: string): Promise<string> => {
    const response = await this.api.request(`/feedback/${id}/photos/${photoId}`)
    if (!response.ok) throw await toError(response)
    return URL.createObjectURL(await response.blob())
  }
  // Saved and scheduled reports (step 3.2, part 1): reports.read, only the caller's own.
  savedReports = () => this.get<SavedReport[]>('/saved-reports')
  saveReport = (report: SaveReport) => this.post('/saved-reports', report)
  deleteSavedReport = (id: string) => this.send('DELETE', `/saved-reports/${id}`)
  updateSavedReport = (id: string, report: SaveReport) => this.send('PUT', `/saved-reports/${id}`, report)
  runSavedReport = (id: string) => this.postJson<ReportRunDetail>(`/saved-reports/${id}/run`, {})
  savedReportRuns = (id: string) => this.get<ReportRun[]>(`/saved-reports/${id}/runs?limit=10`)
  savedReportRun = (id: string, runId: string) => this.get<ReportRunDetail>(`/saved-reports/${id}/runs/${runId}`)
  // Custom visit-form fields (step 3.2, part 2): forms.manage.
  formFields = (includeInactive: boolean) => this.get<FormField[]>(`/form-fields${includeInactive ? '?includeInactive=true' : ''}`)
  createFormField = (field: NewFormField) => this.post('/form-fields', field)
  updateFormField = (id: string, change: { isRequired?: boolean; isActive?: boolean }) => this.send('PUT', `/form-fields/${id}`, change)
  // Platform (step 3.1): only users of the platform company with platform.tenants.manage / access.
  platformTenants = () => this.get<Tenant[]>('/platform/tenants')
  createTenant = (tenant: { code: string; name: string; managerEmail: string; managerPassword: string }) => this.post('/platform/tenants', tenant)
  companyWording = () => this.get<{ texts: Record<string, Partial<Record<'ckb' | 'ar' | 'en' | 'tr' | 'fa', string>>> }>('/company/wording')
  setCompanyWording = (key: string, texts: Partial<Record<'ckb' | 'ar' | 'en' | 'tr' | 'fa', string>>) => this.send('PUT', `/company/wording/${encodeURIComponent(key)}`, { texts })
  updateTenantProfile = (id: string, profile: TenantProfileInput) => this.send('PUT', `/platform/tenants/${id}/profile`, profile)
  updateTenant = (id: string, change: { name?: string; isActive?: boolean; reason: string }) => this.send('PUT', `/platform/tenants/${id}`, change)
  tenantAudit = (id: string, reason: string, action: string) =>
    this.get<TenantAuditEntry[]>(`/platform/tenants/${id}/audit-logs?reason=${encodeURIComponent(reason)}${action ? `&action=${encodeURIComponent(action)}` : ''}`)
  platformAudit = () => this.get<PlatformAuditEntry[]>('/platform/audit-logs')
  // Route history (step 2.11): needs tracking.read; every read is audited by the server.
  trackingUsers = () => this.get<TrackableUser[]>('/tracking/users')
  // month: any date of the month, for example 2026-10-01.
  // month: any date of the month, for example 2026-10-01.
  targets = (month: string) => this.get<TargetRow[]>(`/targets?month=${month}`)
  // Step 5.76: the targets of cities (the whole-company managers and readers only); quantity null or 0 clears.
  cityTargets = (month: string) => this.get<CityTargetRow[]>(`/targets/cities?month=${month}`)
  setCityTarget = (cityId: string, productId: string, month: string, quantity: number | null) => this.send('PUT', '/targets/cities', { cityId, productId, month, quantity })
  // quantity null or 0 clears the target.
  setTarget = (userId: string, productId: string, month: string, quantity: number | null) => this.send('PUT', '/targets', { userId, productId, month, quantity })
  routeDays = (userId: string, month: string) => this.get<RouteDay[]>(`/tracking/days?userId=${userId}&month=${month}`)
  customerHistory = (customerId: string) => this.get<CustomerHistory>(`/customers/${customerId}/history`)
  // One customer's file (owner request 2026-11-26): the customer and what the lists of payments, samples and follow-ups hold for it.
  // Customer returns (step 5.54): written in the field, decided by the sales manager; `mine` lists only what the caller wrote.
  returns = (status: string, customerId?: string, before?: CustomerReturn, mine = false) =>
    this.get<CustomerReturn[]>(`/returns?limit=50${status ? `&status=${status}` : ''}${customerId ? `&customerId=${customerId}` : ''}${mine ? '&mine=true' : ''}${before ? `&before=${encodeURIComponent(before.createdAt)}&beforeId=${before.id}` : ''}`)
  createReturn = (value: NewReturnInput) => this.postJson<{ id: string; number: string; currency: string; total: number; replayed: boolean }>('/returns', value)
  // `lines`: the line numbers to approve (the others are rejected); leave it out to approve every line (step 5.56).
  approveReturn = (id: string, note: string | null, lines?: number[]) => this.post(`/returns/${id}/approve`, { note, ...(lines ? { lines } : {}) })
  rejectReturn = (id: string, reason: string) => this.post(`/returns/${id}/reject`, { note: reason })
  cancelReturn = (id: string, reason: string) => this.post(`/returns/${id}/cancel`, { note: reason })
  // A picture of the goods of a return needs the sign-in, so it is fetched with it and shown from a local address (the page revokes it when it is done).
  returnPhotoUrl = async (id: string, photoId: string): Promise<string> => {
    const response = await this.api.request(`/returns/${id}/photos/${photoId}`)
    if (!response.ok) throw await toError(response)
    return URL.createObjectURL(await response.blob())
  }
  damagedGoods = (from: string, to: string) => this.get<DamagedGoods[]>(`/returns/damaged?from=${from}&to=${to}`)
  customer = (customerId: string) => this.get<Customer>(`/customers/${customerId}`)
  customerPayments = (customerId: string) => this.get<Payment[]>(`/payments?limit=100&customerId=${customerId}`)
  customerSamples = (customerId: string) => this.get<Sample[]>(`/samples?limit=100&customerId=${customerId}`)
  customerFollowUps = (customerId: string) => this.get<FollowUp[]>(`/followups?limit=100&customerId=${customerId}`)
  routeHistory = (userId: string, date: string) => this.get<RouteHistory>(`/tracking/history?userId=${userId}&date=${date}`)
  mapCustomers = () => this.get<MapCustomer[]>('/customers/map')
  auditLogs = (filter: AuditFilter, after?: AuditEntry) => this.get<AuditEntry[]>(auditQuery(filter, after))
  clientErrors = (stage?: string, after?: ClientError) => this.get<ClientError[]>(clientErrorsQuery(stage, after))
  regions = () => this.get<Region[]>('/regions')
  teams = () => this.get<Team[]>('/teams')
  createRegion = (name: string) => this.post('/regions', { name })
  createTeam = (name: string, regionId: string) => this.post('/teams', { name, regionId })
  moveTeam = (teamId: string, regionId: string) => this.send('PUT', `/teams/${teamId}/region`, { regionId })
  // The team leader: a member of the team with the role Supervisor; null clears it.
  setTeamLeader = (teamId: string, userId: string | null) => this.send('PUT', `/teams/${teamId}/leader`, { userId })
  addMember = (teamId: string, userId: string) => this.send('PUT', `/teams/${teamId}/members/${userId}`)
  removeMember = (teamId: string, userId: string) => this.send('DELETE', `/teams/${teamId}/members/${userId}`)

  private async get<T>(path: string): Promise<T> {
    const response = await this.api.request(path)
    if (!response.ok) throw await toError(response)
    return (await response.json()) as T
  }

  private postJson<T>(path: string, body: unknown): Promise<T> {
    return this.sendJson<T>('POST', path, body)
  }

  private async sendJson<T>(method: string, path: string, body: unknown): Promise<T> {
    const response = await this.api.request(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    if (!response.ok) throw await toError(response)
    return (await response.json()) as T
  }

  private post(path: string, body?: unknown): Promise<void> {
    return this.send('POST', path, body)
  }

  private async send(method: string, path: string, body?: unknown): Promise<void> {
    const response = await this.api.request(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    if (!response.ok) throw await toError(response)
  }
}

/** One record or paper behind a secret address, read without signing in (plan step 5.171). Null: there is none, or the link is over. */
export async function openPublic<T>(api: ApiClient, path: '/public/document-check' | '/public/shared-paper', token: string): Promise<T | null> {
  const response = await api.postPublic(path, { token })
  if (response.status === 404) return null
  if (!response.ok) throw await toError(response)
  return (await response.json()) as T
}

async function toError(response: Response): Promise<ApiError> {
  try {
    const problem = (await response.json()) as { code?: unknown }
    return new ApiError(response.status, typeof problem.code === 'string' ? problem.code : null)
  } catch {
    return new ApiError(response.status, null)
  }
}
