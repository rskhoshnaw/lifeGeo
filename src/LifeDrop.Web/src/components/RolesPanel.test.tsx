import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RoleForm, RolesPanel } from './RolesPanel.tsx'
import type { AdminApi, PermissionInfo, Role } from '../api/admin.ts'

const permissions: PermissionInfo[] = [
  { key: 'orders.read', group: 'orders' },
  { key: 'payments.read', group: 'payments' },
]

describe('role form (plan step 4.38)', () => {
  it('sends the name, reach and the ticked permissions', async () => {
    const onSave = vi.fn()
    render(<RoleForm role={null} permissions={permissions} busy={false} onSave={onSave} onClose={() => {}} />)
    await userEvent.type(screen.getByLabelText('Role name'), ' Finance Assistant ')
    await userEvent.selectOptions(screen.getByLabelText('Data reach'), 'tenant')
    await userEvent.click(screen.getByLabelText('payments.read'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith({ name: 'Finance Assistant', dataScope: 'tenant', requiresDeviceBinding: false, permissions: ['payments.read'] })
  })

  it('keeps the name of a default role fixed and starts from its permissions', async () => {
    const onSave = vi.fn()
    const role: Role = { id: 'r1', name: 'SalesRep', dataScope: 'region', permissions: ['orders.read'], userCount: 2, isDefault: true, requiresDeviceBinding: true }
    render(<RoleForm role={role} permissions={permissions} busy={false} onSave={onSave} onClose={() => {}} />)
    expect(screen.getByLabelText('Role name')).toBeDisabled()
    expect(screen.getByLabelText('orders.read')).toBeChecked()
    await userEvent.click(screen.getByLabelText('orders.read'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSave).toHaveBeenCalledWith({ name: 'SalesRep', dataScope: 'region', requiresDeviceBinding: true, permissions: [] })
  })
})

describe('roles list (step 5.144)', () => {
  const role: Role = { id: 'r1', name: 'Helper', dataScope: 'own', permissions: ['orders.read'], userCount: 0, isDefault: false }

  it('opens a role in place of the list, keeps it open with the reason when saving fails, and returns after saving', async () => {
    const updateRole = vi.fn().mockRejectedValueOnce(new Error('no rights')).mockResolvedValue(undefined)
    render(<RolesPanel admin={{ roles: async () => [role], permissions: async () => permissions, updateRole } as unknown as AdminApi} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit role Helper' }))
    expect(screen.queryByRole('table')).toBeNull()
    await userEvent.click(screen.getByLabelText('payments.read'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByLabelText('payments.read')).toBeChecked()   // nothing typed is lost
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(updateRole).toHaveBeenLastCalledWith('r1', expect.objectContaining({ permissions: ['orders.read', 'payments.read'] }))
  })
})
