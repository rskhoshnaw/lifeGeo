import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Shell } from './Shell.tsx'

const page = (id: string, label: string, visible = true) => ({ id, label, visible })
const items = [page('home', 'Home'), page('payments', 'Payments'), page('cash', 'Daily cash'), page('returns', 'Returns'), page('orders', 'Orders'), page('users', 'Users', false), page('account', 'My account')]

function show(current = 'home', kiosk = false, customItems = items) {
  const onSelect = vi.fn()
  render(
    <Shell items={customItems} current={current} onSelect={onSelect} notifications={{ id: 'notifications', label: 'Notifications', count: 0 }} email="m@t1" company="T1" onSignOut={() => {}} kiosk={kiosk}>
      content
    </Shell>,
  )
  return { onSelect, user: userEvent.setup() }
}

describe('Shell', () => {
  it('puts what belongs together under one menu, in menu order, and hides what the user may not open', () => {
    show()
    const menu = screen.getByRole('navigation', { name: 'LifeDrop' })
    const groupOf = (name: string) => within(within(menu).getByRole('button', { name }).parentElement!).getAllByRole('button').map((b) => b.textContent)
    expect(groupOf('Accounting menu')).toEqual(['Accounting', 'Payments', 'Daily cash'])
    expect(groupOf('Sales menu')).toEqual(['Sales', 'Orders', 'Returns'])
    expect(within(menu).queryByRole('button', { name: /Users|Organisation/ })).not.toBeInTheDocument()
    expect(within(menu).getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page')   // a group of one page opens it directly
  })

  it('shows the pages of the open group above the content', async () => {
    const { onSelect, user } = show('payments')
    const tabs = screen.getByRole('navigation', { name: 'Accounting' })
    expect(within(tabs).getByRole('link', { name: 'Payments' })).toHaveAttribute('aria-current', 'page')
    await user.click(within(tabs).getByRole('link', { name: 'Daily cash' }))
    expect(onSelect).toHaveBeenCalledWith('cash')
  })

  it('opens one menu at a time and closes it with Escape, giving the focus back', async () => {
    const { user } = show()
    const sales = screen.getByRole('button', { name: 'Sales menu' })
    const money = screen.getByRole('button', { name: 'Accounting menu' })
    await user.click(sales)
    await user.click(money)
    expect(sales).toHaveAttribute('aria-expanded', 'false')
    expect(money).toHaveAttribute('aria-expanded', 'true')
    await user.tab()
    await user.keyboard('{Escape}')
    expect(money).toHaveAttribute('aria-expanded', 'false')
    expect(money).toHaveFocus()
  })

  it('finds a page with Ctrl+K by its name or its group and opens it with Enter', async () => {
    const { onSelect, user } = show()
    await user.keyboard('{Control>}k{/Control}')
    const box = screen.getByRole('combobox', { name: 'Go to a page…' })
    await user.type(box, 'users')
    expect(screen.getByRole('status')).toHaveTextContent('No page has this name.')
    await user.clear(box)
    await user.type(box, 'accounting')
    expect(screen.getAllByRole('option').filter((o) => o.id).map((o) => o.id)).toEqual(['page-payments', 'page-cash'])
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onSelect).toHaveBeenCalledWith('cash')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('opens the dashboard page directly, no submenu, even when overview has several pages (owner request)', async () => {
    const { onSelect, user } = show('home', false, [...items, page('alerts', 'Alerts'), page('approvals', 'Approvals')])
    const dashboard = screen.getByRole('button', { name: 'Dashboard' })
    expect(dashboard).not.toHaveAttribute('aria-expanded')
    await user.click(dashboard)
    expect(onSelect).toHaveBeenCalledWith('home')
  })

  it('gives a screen account no menu and no page search', async () => {
    const { user } = show('home', true)
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
