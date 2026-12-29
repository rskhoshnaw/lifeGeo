import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { answerAsk } from '../test-ask.ts'
import type { AdminApi, SavedView } from '../api/admin.ts'
import { SavedViews } from './SavedViews.tsx'

const view = (id: string, name: string, filters: object = { q: name }): SavedView => ({ id, page: 'orders', name, filters })

describe('saved views of a filtered list (step 5.175)', () => {
  it('shows nothing when the page has no view and nothing is filtered now', async () => {
    const { container } = render(<SavedViews admin={{ savedViews: async () => [] } as unknown as AdminApi} page="orders" value={null} onApply={() => {}} />)
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('applies a chosen view and can delete it', async () => {
    const user = userEvent.setup()
    const deleteView = vi.fn(async () => undefined)
    const onApply = vi.fn()
    const admin = { savedViews: async () => [view('v1', 'Mine')], deleteView } as unknown as AdminApi
    render(<SavedViews admin={admin} page="orders" value={null} onApply={onApply} />)
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Saved views' }), 'v1')
    expect(onApply).toHaveBeenCalledWith({ q: 'Mine' })
    await user.click(await screen.findByRole('button', { name: 'Delete the view Mine' }))
    expect(deleteView).toHaveBeenCalledWith('v1')
  })

  it('saves the current filter under a name the owner gives', async () => {
    const user = userEvent.setup()
    const saveView = vi.fn(async () => undefined)
    const admin = { savedViews: async () => [], saveView } as unknown as AdminApi
    render(<SavedViews admin={admin} page="orders" value={{ q: 'x' }} onApply={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Save this view' }))
    await answerAsk(['My view'])
    expect(saveView).toHaveBeenCalledWith(expect.any(String), 'orders', 'My view', { q: 'x' })
  })
})
