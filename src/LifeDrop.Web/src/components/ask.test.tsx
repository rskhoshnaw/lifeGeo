import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { askReason, askSure, askValue } from './ask.tsx'

describe('question windows (step 5.144)', () => {
  it('does not go on without a reason, gives it back trimmed, and closes', async () => {
    const user = userEvent.setup()
    const answer = askReason('Why?')
    const box = await screen.findByRole('textbox', { name: 'Reason' })
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    await user.type(box, '   ')
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()   // blanks are no reason
    expect(screen.getByText('Write the reason to continue.')).toBeInTheDocument()
    await user.type(box, 'closed ')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await answer).toBe('closed')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('gives nothing back when the user goes back or closes the window, and the focus returns to the button', async () => {
    const user = userEvent.setup()
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    const sure = askSure('Delete it?')
    await user.click(await screen.findByRole('button', { name: 'Go back' }))
    expect(await sure).toBe(false)
    await waitFor(() => expect(opener).toHaveFocus())
    opener.remove()
    const reason = askReason('Why?')
    await user.click(await screen.findByRole('button', { name: 'Close window' }))
    expect(await reason).toBeNull()
  })

  it('says what is wrong with a value and stays open until it is right', async () => {
    const user = userEvent.setup()
    const answer = askValue('Price', '5', { check: (v) => (v === '7' ? null : 'Not a price') })
    await user.click(await screen.findByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Not a price')
    const box = screen.getByRole('textbox', { name: 'New value' })
    expect(box).toHaveAttribute('aria-invalid', 'true')
    await user.clear(box)
    await user.type(box, '7')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await answer).toBe('7')
  })
})
