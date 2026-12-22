import { render, screen } from '@testing-library/react'
import type { AdminApi, Me, UserSummary } from '../api/admin.ts'
import { UsersPage } from './UsersPage.tsx'

const base = { regionId: null, activeSessions: 0, isActive: true } as const
const users = [
  { ...base, id: 'u1', email: 'lonely@t1', roles: ['Supervisor', 'WarehouseManager'], teamId: null, teamName: null },
  { ...base, id: 'u2', email: 'placed@t1', roles: ['Supervisor'], teamId: 't1', teamName: 'Team A' },
  { ...base, id: 'u3', email: 'rep@t1', roles: ['SalesRep'], teamId: null, teamName: null },
  { ...base, id: 'u4', email: 'gone@t1', roles: ['Supervisor'], teamId: null, teamName: null, isActive: false },
] as UserSummary[]

describe('supervisor without a team (owner report 2026-12-01)', () => {
  it('warns about an active supervisor who is in no team, and only about that one', async () => {
    const admin = { users: vi.fn().mockResolvedValue(users) } as unknown as AdminApi
    render(<UsersPage admin={admin} me={{ id: 'm', email: null, roles: [], permissions: [] } as Me} />)
    expect(await screen.findByText(/lonely@t1 is a supervisor but is not in any team/)).toBeInTheDocument()
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
})
