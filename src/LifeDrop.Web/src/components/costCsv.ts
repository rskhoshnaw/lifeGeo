import { parseCsv } from './csv.ts'

/** The lines of a cost list: "code, cost". A first line with the names code and cost gives the columns; a line that cannot be read is named by its number. */
export function costsFromText(text: string): { rows: { code: string; cost: number }[]; bad: number[] } {
  const latin = text.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0)).replace(/٫/g, '.').replace(/[،؛;\t]/g, ',')
  const records = parseCsv(latin)
  const head = records[0]?.map((x) => x.trim().toLowerCase()) ?? []
  const titled = head.includes('code') && head.includes('cost')
  const [codeAt, costAt] = titled ? [head.indexOf('code'), head.indexOf('cost')] : [0, 1]
  const rows: { code: string; cost: number }[] = []
  const bad: number[] = []
  records.forEach((r, i) => {
    if (titled && i === 0) return
    const code = (r[codeAt] ?? '').trim().replace(/^'(?=[=+\-@])/, '')
    const cost = (r[costAt] ?? '').trim()
    if (code && /^\d+(\.\d{1,8})?$/.test(cost) && (titled || r.length === 2)) rows.push({ code, cost: Number(cost) })
    else bad.push(i + 1)
  })
  return { rows, bad }
}
