// Prints the sheet alone; "save as PDF" is the browser's own print dialog, which draws Kurdish and Arabic text correctly.
export function printDocument() {
  document.body.classList.add('print-document')
  window.addEventListener('afterprint', () => document.body.classList.remove('print-document'), { once: true })
  window.print()
}

/** Prints the sheets of an open window, one page each. A window lies over the page and scrolls, so a copy next to the page is printed instead. */
export function printCopies(from: HTMLElement) {
  printOnly([...from.querySelectorAll('.a4-sheet')].map((sheet) => sheet.cloneNode(true)))
}

function printOnly(sheets: Node[]) {
  const copy = document.createElement('div')
  copy.id = 'print-copy'
  copy.append(...sheets)
  document.body.append(copy)
  document.body.classList.add('print-copy')
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('print-copy')
    copy.remove()
  }, { once: true })
  window.print()
}

/** The tables of a part of the page as rows for a file: numbers as numbers, each table under its name. */
export function tableRows(from: HTMLElement): (string | number)[][] {
  const text = (cell: Element) => (cell.textContent ?? '').replace(/[\u2066-\u2069]/g, '').trim()
  const value = (cell: Element) => { const x = text(cell); return /^-?[\d,]+(\.\d+)?$/.test(x) ? Number(x.replace(/,/g, '')) : x }
  return [...from.querySelectorAll('table')].flatMap((table, i) => [...(i > 0 ? [[]] : []), ...(table.getAttribute('aria-label') ? [[table.getAttribute('aria-label')!]] : []), ...[...table.rows].map((row) => [...row.cells].map(value))])
}

/** Prints the same tables on paper, under one title. */
export function printTables(title: string, from: HTMLElement) {
  const sheet = document.createElement('article')
  sheet.className = 'a4-sheet'
  const head = document.createElement('h3')
  head.className = 'text-xl font-bold'
  head.textContent = title
  sheet.append(head, ...[...from.querySelectorAll('table')].map((table) => table.cloneNode(true)))
  printOnly([sheet])
}
