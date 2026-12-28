// Prints the sheet alone; "save as PDF" is the browser's own print dialog, which draws Kurdish and Arabic text correctly.
export function printDocument() {
  document.body.classList.add('print-document')
  window.addEventListener('afterprint', () => document.body.classList.remove('print-document'), { once: true })
  window.print()
}

/** Prints the sheets of an open window, one page each. A window lies over the page and scrolls, so a copy next to the page is printed instead. */
export function printCopies(from: HTMLElement) {
  const copy = document.createElement('div')
  copy.id = 'print-copy'
  copy.append(...[...from.querySelectorAll('.a4-sheet')].map((sheet) => sheet.cloneNode(true)))
  document.body.append(copy)
  document.body.classList.add('print-copy')
  window.addEventListener('afterprint', () => {
    document.body.classList.remove('print-copy')
    copy.remove()
  }, { once: true })
  window.print()
}
