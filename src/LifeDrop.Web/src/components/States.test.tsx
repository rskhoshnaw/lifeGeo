import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ApiError } from '../api/admin.ts'
import { Loaded } from './States.tsx'
import { Views } from './Tabs.tsx'
import { useLoad } from './useLoad.ts'

function List({ load }: { load: () => Promise<string[]> }) {
  const list = useLoad(load)
  return <><Loaded load={list} none="No rows">{(rows) => <ul>{rows.map((r) => <li key={r}>{r}</li>)}</ul>}</Loaded><button onClick={list.reload}>again</button></>
}

describe('states of a list (step 5.144)', () => {
  it('shows the skeleton, then says there is no connection and tries again', async () => {
    const load = vi.fn<() => Promise<string[]>>().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValue(['one'])
    render(<List load={load} />)
    expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
    expect(await screen.findByText('No connection to the server')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('one')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('tells a missing permission apart from an empty list, and offers no retry for it', async () => {
    const view = render(<List load={vi.fn().mockRejectedValue(new ApiError(403, 'FORBIDDEN'))} />)
    expect(await screen.findByText('You do not have access to this part')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    view.unmount()
    render(<List load={vi.fn().mockResolvedValue([])} />)
    expect(await screen.findByText('No rows')).toBeInTheDocument()
  })

  it('keeps the rows that are there when a later try fails', async () => {
    const load = vi.fn<() => Promise<string[]>>().mockResolvedValueOnce(['one']).mockRejectedValue(new ApiError(500, null))
    render(<List load={load} />)
    await screen.findByText('one')
    await userEvent.click(screen.getByRole('button', { name: 'again' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('one')).toBeInTheDocument()
  })
})

describe('tabs with their panels', () => {
  it('keeps what was typed in a tab when another one is looked at, and makes a panel only when it is opened', async () => {
    const second = vi.fn(() => <p>second</p>)
    render(<Views name="x" label="X" items={[{ id: 'a', label: 'A', content: () => <input aria-label="box" /> }, { id: 'b', label: 'B', content: second }]} />)
    await userEvent.type(screen.getByLabelText('box'), 'typed')
    expect(second).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('tab', { name: 'B' }))
    expect(screen.getByText('second')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: 'A' }))
    expect(screen.getByLabelText('box')).toHaveValue('typed')
  })
})
