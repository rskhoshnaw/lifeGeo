import { fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/** Answers the panel's own confirmation window (components/ask.tsx) in a test: the values of its fields in order, or null to go back. */
export async function answerAsk(values: string[] | null = []) {
  const form = await waitFor(() => {
    const open = document.querySelector<HTMLElement>('[data-ask]')
    if (!open) throw new Error('no question is open')
    return open
  })
  const user = userEvent.setup()
  const boxes = form.querySelectorAll<HTMLInputElement>('input, textarea')
  for (const [i, value] of (values ?? []).entries()) {
    if (boxes[i]!.type === 'date') fireEvent.change(boxes[i]!, { target: { value } })
    else {
      await user.clear(boxes[i]!)
      if (value) await user.type(boxes[i]!, value)
    }
  }
  await user.click(values === null ? within(form).getByRole('button', { name: 'Back' }) : form.querySelector<HTMLElement>('button[type="submit"]')!)
  await waitFor(() => { if (form.isConnected) throw new Error('the question is still open') })
}
