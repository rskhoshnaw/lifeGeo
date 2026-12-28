import type { GlAccount, JournalEntry } from '../api/admin.ts'
import { hasText, t, type TextKey } from '../i18n.ts'
import { money } from './money.ts'

/** The name of an account: the one the owner wrote, or the built-in name in the reader's language. */
export const accountName = (name: string | null, systemKey: string | null) => name ?? (systemKey ? t(`web.gl.account.${systemKey}` as TextKey) : '')
export const accountLabel = (a: Pick<GlAccount, 'code' | 'name' | 'systemKey'>) => `${a.code} · ${accountName(a.name, a.systemKey)}`

/** What made the entry: the event of the program that wrote it, else the kind of voucher. */
export const entryKind = (e: Pick<JournalEntry, 'kind' | 'event'>) => {
  const key = `web.gl.event.${e.event}`
  return t(e.event && hasText(key) ? key : `web.gl.kind.${e.kind}`)
}

/** A balance with the side it stands on; nothing on the account has no side. */
export const balanceText = (value: number) => (value === 0 ? money(0, 'IQD') : `${money(Math.abs(value), 'IQD')} ${t(value > 0 ? 'web.soon.debit' : 'web.soon.credit')}`)

/** The accounts as a tree, each with its depth; the ones on one level stand in the order of their codes. */
export function accountTree(accounts: GlAccount[]): { account: GlAccount; depth: number }[] {
  const below = (parent: string | null, depth: number): { account: GlAccount; depth: number }[] =>
    accounts.filter((a) => a.parentId === parent).sort((a, b) => (a.code < b.code ? -1 : 1)).flatMap((account) => [{ account, depth }, ...below(account.id, depth + 1)])
  return below(null, 0)
}

/** Whether a voucher written by hand may use the account. */
export const takesVoucher = (a: GlAccount) => !a.isGroup && a.isActive && a.manualPosting

// Whole numbers (thousandths of a dinar, BigInt), so the shown sums have no fraction error. The same rules as migration 0103: every line is rounded to 3 decimals, half up, and a
// difference below one dinar that comes from the conversion is taken by a line in dollars. The server decides; this is what the writer sees before that.
const scaled = (value: number, decimals: number) => BigInt(value.toFixed(decimals).replace('.', ''))
const base = (amount: number, currency: string, rate: number) => (currency === 'IQD' ? scaled(amount, 3) : (scaled(amount, 3) * scaled(rate, 8) + 50_000_000n) / 100_000_000n)

/** The totals in dinars; null when a line is in dollars and the day has no rate. */
export function voucherTotals(lines: { currency: string; debit: number; credit: number }[], rate: number | null) {
  const foreign = lines.some((l) => l.currency !== 'IQD')
  if (foreign && !rate) return null
  const sum = (side: 'debit' | 'credit') => lines.reduce((all, l) => all + base(l[side], l.currency, rate ?? 1), 0n)
  const [debit, credit] = [sum('debit'), sum('credit')]
  const difference = debit - credit
  const rounding = foreign && difference < 1000n && difference > -1000n
  return { debit: Number(debit) / 1000, credit: Number(credit) / 1000, difference: rounding ? 0 : Number(difference) / 1000, balanced: debit > 0n && credit > 0n && (difference === 0n || rounding) }
}
