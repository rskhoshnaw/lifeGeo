import { pageFromHash, pageHash } from './pageAddress.ts'

describe('the address of a page', () => {
  it('opens every page of the menu and the notifications, and nothing else', () => {
    expect(pageFromHash(pageHash('orders'))).toBe('orders')
    expect(pageFromHash('#/notifications')).toBe('notifications')
    for (const hash of ['', '#', '#/', '#/nothing', '#/toString', '#/orders/1', 'orders']) expect(pageFromHash(hash)).toBeNull()
  })
})
