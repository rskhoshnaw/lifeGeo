type Cell = string | number | null | undefined

// A leading = + - @ would be run as a formula by a spreadsheet, so text that starts with one gets an apostrophe (as the server's exports do).
const quote = (value: Cell) => (typeof value === 'number' ? String(value) : `"${(value ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`)
export const csvText = (rows: Cell[][]) => '\ufeff' + rows.map((r) => r.map(quote).join(',')).join('\r\n')

/** Saves rows as a CSV file (UTF-8 with a mark, so Excel reads Kurdish and Arabic names). */
export function downloadCsv(name: string, rows: Cell[][]) {
  const url = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
