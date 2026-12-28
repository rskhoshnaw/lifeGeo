import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ask, askReason, confirmAction, dismissAsk } from './ask.tsx'

describe('the confirmation window (step 5.144)', () => {
  it('does not accept an empty reason and gives the trimmed one', async () => {
    const user = userEvent.setup()
    const done = vi.fn()
    void askReason('Void S-1', 'Reason?').then(done)
    const box = await screen.findByRole('textbox', { name: 'Reason?' })
    await user.type(box, '   ')
    await user.click(screen.getByRole('button', { name: 'Void S-1' }))
    expect(screen.getByRole('alert')).toHaveTextContent('This field must be filled in.')
    expect(box).toHaveAttribute('aria-invalid', 'true')
    expect(box).toHaveFocus()
    expect(done).not.toHaveBeenCalled()
    await user.type(box, 'typed twice ')
    await user.click(screen.getByRole('button', { name: 'Void S-1' }))
    await waitFor(() => expect(done).toHaveBeenCalledWith('typed twice'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('takes an optional note as empty, which is not the same as going back', async () => {
    const user = userEvent.setup()
    const note = askReason('Approve', 'Note (optional)', { optional: true })
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    expect(await note).toBe('')
    const back = askReason('Approve', 'Note (optional)', { optional: true })
    await user.click(await screen.findByRole('button', { name: 'Back' }))
    expect(await back).toBeNull()
  })

  it('shows why a value cannot be used and keeps it', async () => {
    const user = userEvent.setup()
    const answer = ask({ title: 'Price', confirm: 'Save', fields: [{ label: 'New price', initial: '5', check: (v) => (Number(v) > 0 ? null : 'Not a price') }] })
    const box = await screen.findByRole('textbox', { name: 'New price' })
    await user.clear(box)
    await user.type(box, 'x{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Not a price')
    expect(box).toHaveValue('x')
    await user.clear(box)
    await user.type(box, '7{Enter}')
    expect(await answer).toEqual(['7'])
  })

  it('gives the focus back, and ends without an answer when the session ends', async () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const answer = confirmAction({ title: 'Archive?', confirm: 'Archive' })
    await screen.findByRole('dialog', { name: 'Archive?' })
    dismissAsk()
    expect(await answer).toBe(false)
    expect(opener).toHaveFocus()
    opener.remove()
  })
})
