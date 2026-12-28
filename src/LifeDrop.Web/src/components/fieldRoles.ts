import { can, Permissions, type Me } from '../api/admin.ts'

export type Role = 'seller' | 'driver' | 'stock' | 'manager'
/** The roles of the field desk this user has; with none the page is not in the menu. */
export function fieldRoles(me: Me | null, pages: string[]): Role[] {
  return [
    ...(can(me, ...Permissions.planVisits) ? ['seller' as const] : []),
    ...(can(me, ...Permissions.deliveryWork) ? ['driver' as const] : []),
    ...(pages.includes('warehouse') ? ['stock' as const] : []),
    ...((pages.includes('customers') && can(me, ...Permissions.approveCustomers)) || (pages.includes('returns') && can(me, ...Permissions.approveReturns)) || (pages.includes('payments') && can(me, ...Permissions.managePayments)) ? ['manager' as const] : []),
  ]
}
