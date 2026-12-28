import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useCallback } from 'react'
import { ApiError, type Order } from '../api/admin.ts'
import { csvText } from '../lib/downloadCsv.ts'
import { OrderStages } from './OrderStages.tsx'
import { runEach } from './selection.tsx'
import { LoadState } from './states.tsx'
import { useLoad } from './useLoad.ts'

function List({ read }: { read: () => Promise<string[]> }) {
  const load = useLoad(useCallback(() => read(), [read]))
  return <><LoadState load={load} empty="No orders." />{load.data?.map((x) => <p key={x}>{x}</p>)}</>
}

describe('states of a list (step 5.144)', () => {
  it('shows bars while loading, then the empty state', async () => {
    let give!: (rows: string[]) => void
    const read = () => new Promise<string[]>((r) => (give = r))
    render(<List read={read} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    give([])
    expect(await screen.findByText('No orders.')).toBeInTheDocument()
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
  })

  it('offers to read again after a lost connection', async () => {
    const read = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(['O-1'])
    render(<List read={read} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection to the server.')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('O-1')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('says that the role does not reach here on 403, without a retry that cannot help', async () => {
    render(<List read={vi.fn().mockRejectedValue(new ApiError(403, null))} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission')
    expect(screen.getByText(/Ask your manager/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  })
})

describe('stages of an order (step 5.144)', () => {
  const step = (status: string, at: string) => ({ status, at, actorEmail: null, note: null }) as unknown as NonNullable<Order['history']>[number]
  const names = () => within(screen.getByRole('list', { name: 'Stages of the order' })).getAllByRole('listitem').map((x) => x.textContent)

  it('marks the stage the order is at, with the driver\'s step and the times', () => {
    render(<OrderStages order={{ status: 'on_the_way', history: [step('placed', '2026-12-20T08:00:00Z'), step('preparing', '2026-12-20T09:00:00Z'), step('ready', '2026-12-20T10:00:00Z'), step('handed_over', '2026-12-20T11:00:00Z')] }} />)
    expect(names()).toHaveLength(5)
    expect(names()[0]).toContain('11:00')   // 08:00 UTC in Iraq
    expect(screen.getByText('on the way').closest('li')).toHaveAttribute('aria-current', 'step')
    expect(names()[4]).toBe('delivered')
  })

  it('ends a cancelled order after the last stage it reached', () => {
    render(<OrderStages order={{ status: 'cancelled', history: [step('placed', '2026-12-20T08:00:00Z'), step('preparing', '2026-12-20T09:00:00Z'), step('cancelled', '2026-12-20T09:30:00Z')] }} />)
    expect(names().map((n) => n?.replace(/[\u2066\d].*/, ''))).toEqual(['placed', 'preparing', 'cancelled'])
  })
})

describe('many rows at once (step 5.144)', () => {
  it('goes on after a failure and names what failed', async () => {
    const action = vi.fn(async (n: number) => { if (n === 2) throw new ApiError(403, null) })
    const result = await runEach([1, 2, 3], (n) => `O-${n}`, action)
    await waitFor(() => expect(action).toHaveBeenCalledTimes(3))
    expect(result.done).toBe(2)
    expect(result.failed).toEqual([{ row: 2, text: 'O-2: You do not have permission for this action.' }])
  })

  it('writes a CSV a spreadsheet cannot run as a formula', () => {
    expect(csvText([['name', 'total'], ['=1+1 "x"', 5]])).toBe('\ufeff"name","total"\r\n"\'=1+1 ""x""",5')
  })
})
