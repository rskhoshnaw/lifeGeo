import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AdminApi } from '../api/admin.ts'
import { WholesalerPage } from './WholesalerPage.tsx'

describe('wholesaler officer tools (step 5.111)', () => {
  it('shows the medicine list and links WhatsApp to the chosen wholesaler', async () => {
    const admin = {
      wholesalers: async () => [{ id: 'w1', code: 'W1', name: 'Alpha', openOrders: 0, phone: '0750 111 2233', address: null }],
      wholesalerOrders: async () => [],
      wholesalerProducts: async () => [{ code: 'P1', name: 'Paracetamol', unit: 'box', scientificName: null, manufacturer: 'Acme' }],
    } as unknown as AdminApi
    const user = userEvent.setup()
    render(<WholesalerPage admin={admin} />)
    await user.selectOptions(await screen.findByRole('combobox'), 'w1')
    await user.click(screen.getByRole('button', { name: 'Medicine list' }))
    expect(await screen.findByText('Paracetamol')).toBeInTheDocument()
    const link = await screen.findByRole('link', { name: 'Send by WhatsApp' })
    expect(link.getAttribute('href')).toContain('https://wa.me/9647501112233?text=')
  })
})
