import { saveFile, saveXlsx } from '../lib/downloadCsv.ts'
import { fileType } from '../lib/fileType.ts'
import { parseCsv } from './csv.ts'

// A cell of a CSV text for an Excel file: plain numbers are numbers; a phone (07...), a long barcode and a day stay texts, and the apostrophe before a formula sign is not needed there.
const cell = (text: string) => (/^-?(0|[1-9]\d{0,10})(\.\d+)?$/.test(text) ? Number(text) : text.replace(/^'(?=[=+\-@])/, ''))

// Saves text as a file through the browser (no server round trip). A CSV becomes an Excel file for a user who chose that in his account; `asIs`: a template that is read back stays CSV.
export function downloadText(filename: string, text: string, type: string, asIs = false) {
  if (!asIs && type.startsWith('text/csv') && fileType() === 'xlsx') saveXlsx(filename, parseCsv(text).map((r) => r.map(cell)))
  else saveFile(filename, text, type)
}
