import { parseMoney } from '../pages/moneyInput.ts'

/** A quantity from a number field: up to three decimals, zero for an empty field, null when it cannot be used. */
export function parseQuantity(text: string): number | null {
  if (text.trim() === '') return 0
  const value = Number(text)
  return Number.isFinite(value) && value >= 0 && value < 1e9 && Math.round(value * 1000) / 1000 === value ? value : null
}

/** The price of one piece. Like an amount of money, but a dollar price may have more than two decimals, so in "8.125" the dot is always the decimal mark; "1,250" is twelve hundred and fifty. */
export function parsePrice(text: string, currency: string): number | null {
  const latin = text.trim().replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15)).replace('٫', '.')
  if (currency === 'USD' && /^\d+\.\d{1,8}$/.test(latin)) return Number(latin)
  return parseMoney(text, currency).value ?? null
}

/** Quantity times price without the rounding noise of binary numbers; the server calculates the amount that counts. */
export const lineAmount = (quantity: number, price: number) => Math.round(quantity * price * 1000 + 1e-6) / 1000
