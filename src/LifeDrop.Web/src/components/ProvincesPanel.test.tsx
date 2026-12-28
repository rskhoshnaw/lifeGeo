import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { answerAsk } from '../test-ask.ts'
import type { AdminApi, Place, Province } from '../api/admin.ts'
import { ProvincesPanel } from './ProvincesPanel.tsx'

const province = (id: string, name: string, cityCount: number): Province => ({ id, name, nameCkb: null, nameAr: null, nameEn: null, cityCount })
const city = (id: string, name: string, provinceId: string | null = null): Place =>
  ({ id, parentId: null, kind: 'city', name, nameCkb: null, nameAr: null, nameEn: null, status: 'active', mergedInto: null, childCount: 0, provinceId, provinceName: null })

describe('provinces (step 5.78)', () => {
  it('adds a province, gives a city its province or takes it out, renames, and deletes only an empty one', async () => {
    const createProvince = vi.fn().mockResolvedValue({ id: 'new' })
    const setCityProvince = vi.fn().mockResolvedValue(undefined)
    const updateProvince = vi.fn().mockResolvedValue(undefined)
    const deleteProvince = vi.fn().mockResolvedValue(undefined)
    const admin = {
      provinces: vi.fn().mockResolvedValue([province('p1', 'Kurdistan', 2), province('p2', 'South', 0)]),
      places: vi.fn().mockResolvedValue([city('c1', 'Erbil', 'p1'), city('c2', 'Basra')]),
      createProvince, setCityProvince, updateProvince, deleteProvince,
    } as unknown as AdminApi
    const user = userEvent.setup()
    render(<ProvincesPanel admin={admin} />)
    expect(await screen.findByText('2 cities')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add province' }))
    await user.type(screen.getByRole('textbox', { name: 'Province name' }), '  Duhok ')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Add province' }))
    await waitFor(() => expect(createProvince).toHaveBeenCalledWith({ name: 'Duhok', nameCkb: null, nameAr: null, nameEn: null }))

    await user.selectOptions(screen.getByRole('combobox', { name: 'Province Basra' }), 'p2')
    await waitFor(() => expect(setCityProvince).toHaveBeenCalledWith('c2', 'p2'))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Province Erbil' }), '')                       // taken out of its province
    await waitFor(() => expect(setCityProvince).toHaveBeenLastCalledWith('c1', null))

    await user.click(screen.getByRole('button', { name: 'Rename Kurdistan' }))
    expect(screen.getByRole('textbox', { name: 'Province name' })).toHaveValue('Kurdistan')
    await user.type(screen.getByRole('textbox', { name: 'Province name' }), ' region')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(updateProvince).toHaveBeenCalledWith('p1', { name: 'Kurdistan region', nameCkb: null, nameAr: null, nameEn: null }))

    expect(screen.getByRole('button', { name: 'Delete Kurdistan' })).toBeDisabled()                               // two cities still belong to it
    await user.click(screen.getByRole('button', { name: 'Delete South' }))
    await answerAsk()
    await waitFor(() => expect(deleteProvince).toHaveBeenCalledWith('p2'))
  })

  it('does not put an alert on the whole screen when the provinces cannot be read', async () => {
    const admin = { provinces: vi.fn().mockRejectedValue(new Error('x')), places: vi.fn().mockResolvedValue([]) } as unknown as AdminApi
    render(<ProvincesPanel admin={admin} />)
    expect(await screen.findByText(/cannot be read now/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
