import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { AdminApi } from '../api/admin.ts'
import { WordingPage } from './WordingPage.tsx'

describe('WordingPage (step 5.123)', () => {
  it('saves a term in one language, keeps the others, and refuses a text that lost its placeholder', async () => {
    const user = userEvent.setup()
    const set = vi.fn(async () => {})
    const saved = vi.fn()
    const admin = { companyWording: async () => ({ texts: { 'web.teams.removeFrom': { ckb: 'x {user} {team}' } } }), setCompanyWording: set } as unknown as AdminApi
    render(<WordingPage admin={admin} onSaved={saved} />)

    await user.type(await screen.findByLabelText('Search'), 'web.teams.removeFrom')
    const box = screen.getByRole('textbox', { name: 'Your own text: Remove {{user} from {{team}'.replaceAll('{{', '{') })
    await user.type(box, 'Take out')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.clear(box)
    await user.type(box, 'Take {{user} out of {{team}')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(set).toHaveBeenCalledWith('web.teams.removeFrom', { ckb: 'x {user} {team}', en: 'Take {user} out of {team}' }))
    expect(saved).toHaveBeenCalledWith({ 'web.teams.removeFrom': { ckb: 'x {user} {team}', en: 'Take {user} out of {team}' } })
  })
})
