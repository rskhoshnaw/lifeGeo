import { fireEvent, within } from '@testing-library/react'

/** Answers the panel's own question windows (components/ask.tsx) as they open: a text is typed and sent, true agrees, null or false goes back. The last answer is used again.
 *  The returned mock is called with the text of every question. */
export function answerDialogs(...answers: (string | boolean | null)[]) {
  const asked = vi.fn<(text: string) => string | void>()
  const seen = new WeakSet<Element>()
  const answer = () => {
    for (const host of document.body.children) {
      const dialog = host.querySelector<HTMLElement>(':scope > dialog')
      if (!dialog || seen.has(dialog) || !within(dialog).queryByRole('button', { name: 'Continue' })) continue
      seen.add(dialog)
      const field = dialog.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
      const now = asked(field ? dialog.getAttribute('aria-label')! : dialog.querySelector('form p')!.textContent!)
      const value = now ?? (answers.length > 1 ? answers.shift()! : answers[0]!)   // mockReturnValueOnce wins
      if (typeof value === 'string' && field) fireEvent.change(field, { target: { value } })
      fireEvent.click(within(dialog).getByRole('button', { name: value === null || value === false ? 'Go back' : 'Continue' }))
    }
  }
  const observer = new MutationObserver(answer)
  observer.observe(document.body, { childList: true, subtree: true })
  onTestFinished(() => {
    observer.disconnect()
    for (const host of [...document.body.children]) if (host.querySelector(':scope > dialog')) host.remove()   // a window that a failed test left open does not disturb the next one
  })
  return asked
}
