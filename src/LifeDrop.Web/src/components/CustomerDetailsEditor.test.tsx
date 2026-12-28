import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CustomerDetailsEditor } from './CustomerDetailsEditor.tsx'
import type { AdminApi, Customer, MapCustomer } from '../api/admin.ts'

// WebGL is not available in jsdom; the map is replaced by a button that "clicks" the map at a fixed spot.
vi.mock('./CustomerLocationMap.tsx', () => ({
  CustomerLocationMap: ({ canMove, onPick }: { canMove: boolean; onPick: (a: number, b: number) => void }) => <div>{canMove && <button onClick={() => onPick(36.2, 44.1)}>click map</button>}</div>,
}))

const customer = { id: 'c1', type: 'Doctor', code: 'D-1', name: 'Dr. Ali', clinicName: 'Azadi Complex', specialty: 'pediatrics', cooperates: true, dealer: null, customerClass: 'B' } as Customer
const pharmacy = {
  id: 'c2', type: 'Pharmacy', code: 'P-1', name: 'Shifa', phone: '0750', phone2: '0751', contactName: 'Ali', address: 'By the bridge', notes: 'Closed on Friday', placeId: 'p1',
  placePath: [{ id: 'p1', kind: 'city', name: 'Erbil' }], cooperates: false, dealer: null,
} as unknown as Customer

function fake(over: Record<string, unknown> = {}, map: MapCustomer[] = []) {
  return {
    editCustomer: vi.fn().mockResolvedValue(undefined), setCustomerDoctor: vi.fn().mockResolvedValue(undefined), setCustomerProfile: vi.fn().mockResolvedValue(undefined),
    whatsAppConsent: vi.fn(async () => ({ optIn: false, at: null })), setCustomerContact: vi.fn().mockResolvedValue(undefined), setCustomerLocation: vi.fn().mockResolvedValue(undefined),
    places: async () => [], mapCustomers: async () => map, ...over,
  }
}
const here = (id: string, latitude: number, longitude: number): MapCustomer => ({ id, code: 'X', name: 'X', type: 'Pharmacy', latitude, longitude, geofenceRadiusMeters: 20 })

describe('customer details editor (plan steps 4.27 and 5.106)', () => {
  it('shows the doctor fields only for a doctor and saves them with the type, code and name', async () => {
    const admin = fake()
    const onSaved = vi.fn()
    render(<CustomerDetailsEditor admin={admin as unknown as AdminApi} customer={customer} onClose={() => {}} onSaved={onSaved} />)

    expect(screen.getByLabelText('Clinic / medical complex')).toHaveValue('Azadi Complex')
    await userEvent.selectOptions(screen.getByLabelText('Specialty'), 'orthopedics')
    await userEvent.selectOptions(screen.getByLabelText('Dealer'), 'yes')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(admin.editCustomer).toHaveBeenCalledWith('c1', { type: 'Doctor', code: 'D-1', name: 'Dr. Ali' })
    expect(admin.setCustomerDoctor).toHaveBeenCalledWith('c1', { clinicName: 'Azadi Complex', specialty: 'orthopedics', cooperates: true, dealer: true, customerClass: 'B' })
    expect(admin.setCustomerProfile).not.toHaveBeenCalled()      // nothing else changed: nothing else is sent
    expect(admin.setCustomerContact).not.toHaveBeenCalled()
    expect(admin.setCustomerLocation).not.toHaveBeenCalled()
  })

  it('hides the doctor fields for a medical assistant and sends nothing that did not change', async () => {
    const admin = fake()
    render(<CustomerDetailsEditor admin={admin as unknown as AdminApi} customer={{ ...customer, type: 'MedicalAssistant' }} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.queryByLabelText('Specialty')).toBeNull()
    expect(screen.getByRole('option', { name: 'Medical assistant' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(admin.editCustomer).toHaveBeenCalledWith('c1', { type: 'MedicalAssistant', code: 'D-1', name: 'Dr. Ali' }))
    expect(admin.setCustomerDoctor).not.toHaveBeenCalled()
  })

  // Step 5.106: every other detail of every type can be edited in the same form.
  it('edits the phone, second phone, contact person, address, note, cooperates and dealer of a pharmacy, each part sent once', async () => {
    const admin = fake()
    render(<CustomerDetailsEditor admin={admin as unknown as AdminApi} customer={pharmacy} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.getByLabelText('Second phone / WhatsApp')).toHaveValue('0751')                       // it is shown (it could not be edited anywhere before)
    await userEvent.click(screen.getByRole('tab', { name: 'Contact and address' }))
    await userEvent.clear(screen.getByLabelText('Mobile / WhatsApp'))
    await userEvent.type(screen.getByLabelText('Mobile / WhatsApp'), '0770 111')
    await userEvent.clear(screen.getByLabelText('Second phone / WhatsApp'))
    await userEvent.type(screen.getByLabelText('Second phone / WhatsApp'), '0780 222')
    await userEvent.clear(screen.getByLabelText('Address note'))
    await userEvent.type(screen.getByLabelText('Address note'), 'Main road')
    await userEvent.click(screen.getByRole('tab', { name: 'Main details' }))
    await userEvent.selectOptions(screen.getByLabelText('Cooperates'), 'yes')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(admin.setCustomerDoctor).toHaveBeenCalled())
    expect(admin.setCustomerProfile).toHaveBeenCalledWith('c2', { phone: '0770 111', address: 'Main road', placeId: 'p1' })
    expect(admin.setCustomerContact).toHaveBeenCalledWith('c2', { contactName: 'Ali', phone2: '0780 222', notes: 'Closed on Friday' })
    expect(admin.setCustomerDoctor).toHaveBeenCalledWith('c2', { clinicName: null, specialty: null, cooperates: true, dealer: null, customerClass: null })   // a pharmacy has no doctor fields
  })

  it('shows the position the customer has and saves a typed or clicked one only when it changed', async () => {
    const admin = fake({}, [here('c2', 36.19, 44.01)])
    const { unmount } = render(<CustomerDetailsEditor admin={admin as unknown as AdminApi} customer={pharmacy} onClose={() => {}} onSaved={() => {}} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Place and position' }))
    await waitFor(() => expect(screen.getByLabelText('Latitude')).toHaveValue('36.19'))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(admin.editCustomer).toHaveBeenCalled())
    expect(admin.setCustomerLocation).not.toHaveBeenCalled()                                 // unchanged
    unmount()

    const second = fake({}, [here('c2', 36.19, 44.01)])
    render(<CustomerDetailsEditor admin={second as unknown as AdminApi} customer={pharmacy} onClose={() => {}} onSaved={() => {}} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Place and position' }))
    await waitFor(() => expect(screen.getByLabelText('Latitude')).toHaveValue('36.19'))
    await userEvent.clear(screen.getByLabelText('Latitude'))
    await userEvent.type(screen.getByLabelText('Latitude'), '36.3')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(second.setCustomerLocation).toHaveBeenCalledWith('c2', 36.3, 44.01))
  })

  it('puts a click on the map into the boxes, gives a customer without position one, and refuses a wrong pair', async () => {
    const admin = fake()
    render(<CustomerDetailsEditor admin={admin as unknown as AdminApi} customer={pharmacy} onClose={() => {}} onSaved={() => {}} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Place and position' }))
    await waitFor(() => expect(screen.getByLabelText('Latitude')).toHaveValue(''))
    await userEvent.type(screen.getByLabelText('Latitude'), '95')
    expect(screen.getByRole('alert')).toBeInTheDocument()                                      // one box, and out of range
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'click map' }))
    expect(screen.getByLabelText('Latitude')).toHaveValue('36.200000')
    expect(screen.getByLabelText('Longitude')).toHaveValue('44.100000')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(admin.setCustomerLocation).toHaveBeenCalledWith('c2', 36.2, 44.1))
  })

  it('has no position part for someone who may not move customers', async () => {
    render(<CustomerDetailsEditor admin={fake() as unknown as AdminApi} customer={pharmacy} canMove={false} onClose={() => {}} onSaved={() => {}} />)
    expect(screen.queryByLabelText('Latitude')).toBeNull()
    expect(screen.queryByRole('button', { name: 'click map' })).toBeNull()
  })

  it('keeps what was typed when the tab changes, and asks before it is thrown away', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const onClose = vi.fn()
    const { unmount } = render(<CustomerDetailsEditor admin={fake() as unknown as AdminApi} customer={pharmacy} onClose={onClose} onSaved={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(confirm).not.toHaveBeenCalled()                                                     // nothing changed: no question
    expect(onClose).toHaveBeenCalledTimes(1)
    unmount()

    render(<CustomerDetailsEditor admin={fake() as unknown as AdminApi} customer={pharmacy} onClose={onClose} onSaved={() => {}} />)
    await userEvent.type(screen.getByLabelText('Name'), ' 2')
    await userEvent.click(screen.getByRole('tab', { name: 'Contact and address' }))
    await userEvent.keyboard('{ArrowLeft}')                                                    // the arrow keys move between the tabs
    expect(screen.getByRole('tab', { name: 'Main details' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByLabelText('Name')).toHaveValue(`${pharmacy.name} 2`)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)                                                   // "no": still here
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    confirm.mockRestore()
  })
})
