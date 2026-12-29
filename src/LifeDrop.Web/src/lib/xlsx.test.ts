import { sheetXml, xlsxBytes } from './xlsx.ts'

// The file this module builds was opened by hand with openpyxl (Python) outside this suite, confirming a real
// spreadsheet reader accepts it; this file only checks the XML and zip bytes that make that possible.
describe('sheetXml', () => {
  it('escapes & < > and keeps numbers as numbers, texts as inline strings', () => {
    const xml = sheetXml([['A & B', '<tag>', 1500], [null, '', 2.5]])
    expect(xml).toContain('A &amp; B')
    expect(xml).toContain('&lt;tag&gt;')
    expect(xml).toContain('<v>1500</v>')
    expect(xml).toContain('<v>2.5</v>')
    expect(xml).not.toContain('<c r="A2">')   // null and an empty string write no cell
  })

  it('drops a non-finite number instead of writing bad XML', () => {
    expect(sheetXml([[Infinity, NaN]])).not.toContain('<v>')
  })
})

describe('xlsxBytes', () => {
  it('builds a zip that starts with the local file signature and holds every required part', () => {
    const bytes = xlsxBytes([['a', 1]])
    expect(bytes[0]).toBe(0x50)   // 'PK'
    expect(bytes[1]).toBe(0x4b)
    const text = new TextDecoder().decode(bytes)
    for (const name of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']) expect(text).toContain(name)
  })
})
