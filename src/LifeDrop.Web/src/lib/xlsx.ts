import type { Cell } from './downloadCsv.ts'

// The smallest Excel file: one sheet, texts in the cells themselves, in a zip without compression (plan step 5.175). Texts are texts, so nothing in them can run as a formula.
const xml = (text: string) => text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const column = (i: number): string => (i < 26 ? '' : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pack = 'http://schemas.openxmlformats.org/package/2006'
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

export function sheetXml(rows: Cell[][]): string {
  const body = rows.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => {
    const at = `${column(c)}${r + 1}`
    if (value === null || value === undefined || value === '') return ''
    return typeof value === 'number' ? (Number.isFinite(value) ? `<c r="${at}"><v>${value}</v></c>` : '') : `<c r="${at}" t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`
  }).join('')}</row>`).join('')
  return `${head}<worksheet xmlns="${main}"><sheetData>${body}</sheetData></worksheet>`
}

const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (data: Uint8Array) => { let c = 0xffffffff; for (const byte of data) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const utf8 = new TextEncoder()
  const parts: Uint8Array[] = []
  const directory: Uint8Array[] = []
  let at = 0
  // [size in bytes, value] one after the other, little end first
  const fields = (...list: [number, number][]) => { const out = new Uint8Array(list.reduce((n, [size]) => n + size, 0)); const view = new DataView(out.buffer); let i = 0; for (const [size, value] of list) { if (size === 2) view.setUint16(i, value, true); else view.setUint32(i, value, true); i += size } return out }
  for (const [name, text] of files) {
    const [n, data] = [utf8.encode(name), utf8.encode(text)]
    const same: [number, number][] = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc32(data)], [4, data.length], [4, data.length], [2, n.length], [2, 0]]
    parts.push(fields([4, 0x04034b50], ...same), n, data)
    directory.push(fields([4, 0x02014b50], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), n)
    at += 30 + n.length + data.length
  }
  const size = directory.reduce((sum, d) => sum + d.length, 0)
  const all = [...parts, ...directory, fields([4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])]
  const out = new Uint8Array(all.reduce((sum, p) => sum + p.length, 0))
  let i = 0
  for (const p of all) { out.set(p, i); i += p.length }
  return out
}

export const xlsxBytes = (rows: Cell[][]) => zip([
  ['[Content_Types].xml', `${head}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
  ['_rels/.rels', `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml', `${head}<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="LifeDrop" sheetId="1" r:id="rId1"/></sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
  ['xl/worksheets/sheet1.xml', sheetXml(rows)],
])
