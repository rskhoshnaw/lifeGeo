import { fileType } from './fileType.ts'
import { xlsxBytes } from './xlsx.ts'

export type Cell = string | number | null | undefined

// A leading = + - @ would be run as a formula by a spreadsheet, so text that starts with one gets an apostrophe (as the server's exports do).
const quote = (value: Cell) => (typeof value === 'number' ? String(value) : `"${(value ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`)
export const csvText = (rows: Cell[][]) => '\ufeff' + rows.map((r) => r.map(quote).join(',')).join('\r\n')

export function saveFile(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
export const saveXlsx = (name: string, rows: Cell[][]) => saveFile(name.replace(/\.csv$/, '') + '.xlsx', xlsxBytes(rows), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

/** Saves rows as a CSV file (UTF-8 with a mark, so Excel reads Kurdish and Arabic names), or as an Excel file for a user who chose that in his account. */
export function downloadCsv(name: string, rows: Cell[][]) {
  if (fileType() === 'xlsx') saveXlsx(name, rows)
  else saveFile(name, csvText(rows), 'text/csv;charset=utf-8')
}
