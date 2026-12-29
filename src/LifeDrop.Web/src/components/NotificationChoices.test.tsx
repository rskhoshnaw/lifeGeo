import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi } from '../api/admin.ts'
import { NotificationChoices } from './NotificationChoices.tsx'

describe('which messages also come to the phone and Telegram (step 5.175)', () => {
  it('shows every group on, and turns one off by muting its kinds', async () => {
    const user = userEvent.setup()
    const setNotificationChoices = vi.fn(async () => undefined)
    const admin = { notificationChoices: vi.fn(async () => ({ kinds: [], muted: [] })), setNotificationChoices } as unknown as AdminApi
    render(<NotificationChoices admin={admin} />)
    const returns = await screen.findByRole('checkbox', { name: 'Returns' })
    expect(returns).toBeChecked()
    await user.click(returns)
    expect(setNotificationChoices).toHaveBeenCalledWith(['return.new', 'return.decided'])
  })

  it('shows a group already muted as off, and turns it back on', async () => {
    const user = userEvent.setup()
    const setNotificationChoices = vi.fn(async () => undefined)
    const admin = { notificationChoices: vi.fn(async () => ({ kinds: [], muted: ['return.new', 'return.decided'] })), setNotificationChoices } as unknown as AdminApi
    render(<NotificationChoices admin={admin} />)
    const returns = await screen.findByRole('checkbox', { name: 'Returns' })
    expect(returns).not.toBeChecked()
    await user.click(returns)
    expect(setNotificationChoices).toHaveBeenCalledWith([])
  })
})
