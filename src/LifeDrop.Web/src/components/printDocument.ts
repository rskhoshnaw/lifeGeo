// Prints the sheet alone; "save as PDF" is the browser's own print dialog, which draws Kurdish and Arabic text correctly.
export function printDocument() {
  document.body.classList.add('print-document')
  window.addEventListener('afterprint', () => document.body.classList.remove('print-document'), { once: true })
  window.print()
}
