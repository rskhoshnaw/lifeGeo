import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ExpiryFlags } from './ExpiryFlags.tsx'
import type { AdminApi, ExpiryFlag } from '../api/admin.ts'
import { t } from '../i18n.ts'

// Plan step 5.140c: the manager ticks which products track expiry; the change goes to the server at once.
describe('expiry flags (step 5.140c)', () => {
  it('lists the products and saves a ticked one', async () => {
    const rows: ExpiryFlag[] = [{ id: 'p1', code: 'P', name: 'Product', tracksExpiry: false }]
    const setTracksExpiry = vi.fn().mockResolvedValue(undefined)
    const admin = { expiryFlags: vi.fn().mockResolvedValue(rows), setTracksExpiry } as unknown as AdminApi
    render(<ExpiryFlags admin={admin} />)
    const box = await screen.findByRole('checkbox', { name: t('web.expiryFlags.tracks', { name: 'Product' }) })
    expect((box as HTMLInputElement).checked).toBe(false)
    await userEvent.click(box)
    await waitFor(() => expect(setTracksExpiry).toHaveBeenCalledWith('p1', true))
    expect((box as HTMLInputElement).checked).toBe(true)
  })

  it('shows the error when saving fails and keeps the box as it was', async () => {
    const rows: ExpiryFlag[] = [{ id: 'p1', code: 'P', name: 'Product', tracksExpiry: true }]
    const admin = { expiryFlags: vi.fn().mockResolvedValue(rows), setTracksExpiry: vi.fn().mockRejectedValue(new Error('no rights')) } as unknown as AdminApi
    render(<ExpiryFlags admin={admin} />)
    const box = await screen.findByRole('checkbox', { name: t('web.expiryFlags.tracks', { name: 'Product' }) })
    await userEvent.click(box)
    expect(await screen.findByRole('alert')).toHaveTextContent('no rights')
    expect((box as HTMLInputElement).checked).toBe(true)
  })
})
