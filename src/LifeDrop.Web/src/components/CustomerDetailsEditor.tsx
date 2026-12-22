import { useEffect, useState } from 'react'
import { AdminApi, customerTypes, doctorClasses, doctorSpecialties, type Customer } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { CustomerLocationMap } from './CustomerLocationMap.tsx'
import { PlaceCascade } from './PlaceCascade.tsx'
import { useAction } from './useLoad.ts'

// Everything about one customer in one form (plan step 4.11, extended in 5.106 at the owner's request): type, code and name; phone, second phone, contact person, address, note; the place (city down
// to the alley); cooperates and dealer for EVERY type; the doctor fields for a doctor; and the position (latitude and longitude, or a click on the map). Saving sends each part only when it changed
// (the type, code and name always, as before); the server checks the permission and the customer's area for each part again. Saving closes the editor and reloads the list.
export function CustomerDetailsEditor({ admin, customer, canMove = true, onClose, onSaved }: { admin: AdminApi; customer: Customer; canMove?: boolean; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState({ type: customer.type, code: customer.code, name: customer.name })
  const [contact, setContact] = useState({
    phone: customer.phone ?? '', phone2: customer.phone2 ?? '', contactName: customer.contactName ?? '', address: customer.address ?? '', notes: customer.notes ?? '',
  })
  const [path, setPath] = useState<string[]>((customer.placePath ?? []).map((p) => p.id))
  const action = useAction(onSaved)
  const [doctor, setDoctor] = useState({
    clinicName: customer.clinicName ?? '',
    specialty: customer.specialty ?? '',
    cooperates: tri(customer.cooperates),
    dealer: tri(customer.dealer),
    customerClass: customer.customerClass ?? '',
  })
  // The position the customer has now (from the map list); the boxes start with it, and a changed pair is saved.
  const [original, setOriginal] = useState<{ latitude: string; longitude: string } | null>(null)
  const [position, setPosition] = useState({ latitude: '', longitude: '' })
  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => admin.mapCustomers())
      .then(
        (all) => {
          if (!active) return
          const found = all.find((c) => c.id === customer.id)
          const start = found ? { latitude: String(found.latitude), longitude: String(found.longitude) } : { latitude: '', longitude: '' }
          setOriginal(start)
          setPosition(start)
        },
        () => active && setOriginal({ latitude: '', longitude: '' }),
      )
    return () => {
      active = false
    }
  }, [admin, customer.id])

  const typeOptions: string[] = customerTypes.some((x) => x.toLowerCase() === form.type.toLowerCase()) ? [...customerTypes] : [...customerTypes, form.type]
  const isDoctor = form.type.toLowerCase() === 'doctor'
  const placeId = path[path.length - 1] ?? null
  const originalPlaceId = customer.placePath?.[customer.placePath.length - 1]?.id ?? customer.placeId ?? null

  const lat = Number(position.latitude)
  const lon = Number(position.longitude)
  const positionSet = position.latitude.trim() !== '' || position.longitude.trim() !== ''
  const positionValid = !positionSet || (position.latitude.trim() !== '' && position.longitude.trim() !== '' && Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)
  const positionChanged = original !== null && positionSet && (position.latitude.trim() !== original.latitude || position.longitude.trim() !== original.longitude)

  async function save() {
    await admin.editCustomer(customer.id, { type: form.type.trim(), code: form.code.trim(), name: form.name.trim() })
    const phone = contact.phone.trim() || null
    const address = contact.address.trim() || null
    if (phone !== (customer.phone ?? null) || address !== (customer.address ?? null) || placeId !== originalPlaceId) await admin.setCustomerProfile(customer.id, { phone, address, placeId })
    const contactName = contact.contactName.trim() || null
    const phone2 = contact.phone2.trim() || null
    const notes = contact.notes.trim() || null
    if (contactName !== (customer.contactName ?? null) || phone2 !== (customer.phone2 ?? null) || notes !== (customer.notes ?? null)) await admin.setCustomerContact(customer.id, { contactName, phone2, notes })
    const details = {
      clinicName: isDoctor ? doctor.clinicName.trim() || null : null,
      specialty: isDoctor ? doctor.specialty || null : null,
      cooperates: fromTri(doctor.cooperates),
      dealer: fromTri(doctor.dealer),
      customerClass: isDoctor ? doctor.customerClass || null : null,
    }
    const doctorChanged = isDoctor
      ? details.clinicName !== (customer.clinicName ?? null) || details.specialty !== (customer.specialty ?? null) || details.customerClass !== (customer.customerClass ?? null)
      : false
    if (doctorChanged || details.cooperates !== (customer.cooperates ?? null) || details.dealer !== (customer.dealer ?? null)) await admin.setCustomerDoctor(customer.id, details)
    if (canMove && positionChanged) await admin.setCustomerLocation(customer.id, lat, lon)
  }

  return (
    <div className="my-3 rounded border p-3 text-sm">
      <h3 className="mb-2 font-semibold">{t('web.customers.editTitle', { customer: `${customer.code} · ${customer.name}` })}</h3>
      {action.error && <p role="alert" className="mb-2 text-red-700">{action.error}</p>}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input aria-label={t('web.customers.code')} placeholder={t('web.customers.code')} className="rounded border px-2 py-1" maxLength={50} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <input aria-label={t('web.customers.name')} placeholder={t('web.customers.name')} className="min-w-64 flex-1 rounded border px-2 py-1" maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select aria-label={t('web.customers.type')} className="rounded border px-2 py-1" value={typeOptions.find((x) => x.toLowerCase() === form.type.toLowerCase()) ?? form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          {typeOptions.map((x) => (
            <option key={x} value={x}>{typeLabel(x)}</option>
          ))}
        </select>
      </div>
      {isDoctor && (
        <fieldset className="mb-2 rounded border p-2">
          <legend className="px-1 font-semibold">{t('web.customers.doctorTitle')}</legend>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={t('web.customers.clinic')} placeholder={t('web.customers.clinic')} className="min-w-64 flex-1 rounded border px-2 py-1" maxLength={150} value={doctor.clinicName} onChange={(e) => setDoctor({ ...doctor, clinicName: e.target.value })} />
            <select aria-label={t('web.customers.specialty')} className="rounded border px-2 py-1" value={doctor.specialty} onChange={(e) => setDoctor({ ...doctor, specialty: e.target.value })}>
              <option value="">{t('web.customers.specialty')}: {t('web.customers.unset')}</option>
              {doctorSpecialties.map((x) => (
                <option key={x} value={x}>{t(`specialty.${x}` as TextKey)}</option>
              ))}
            </select>
            <select aria-label={t('web.customers.class')} className="rounded border px-2 py-1" value={doctor.customerClass} onChange={(e) => setDoctor({ ...doctor, customerClass: e.target.value })}>
              <option value="">{t('web.customers.class')}: {t('web.customers.unset')}</option>
              {doctorClasses.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
          </div>
        </fieldset>
      )}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input aria-label={t('web.customers.phone')} placeholder={t('web.customers.phone')} className="rounded border px-2 py-1" maxLength={40} value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} />
        <input aria-label={t('web.customers.phone2')} placeholder={t('web.customers.phone2')} className="rounded border px-2 py-1" maxLength={40} value={contact.phone2} onChange={(e) => setContact({ ...contact, phone2: e.target.value })} />
        <input aria-label={t('web.customers.contactName')} placeholder={t('web.customers.contactName')} className="rounded border px-2 py-1" maxLength={100} value={contact.contactName} onChange={(e) => setContact({ ...contact, contactName: e.target.value })} />
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input aria-label={t('web.customers.address')} placeholder={t('web.customers.address')} className="min-w-64 flex-1 rounded border px-2 py-1" maxLength={300} value={contact.address} onChange={(e) => setContact({ ...contact, address: e.target.value })} />
        <input aria-label={t('web.customers.notes')} placeholder={t('web.customers.notes')} className="min-w-64 flex-1 rounded border px-2 py-1" maxLength={500} value={contact.notes} onChange={(e) => setContact({ ...contact, notes: e.target.value })} />
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <PlaceCascade admin={admin} path={path} onChange={setPath} />
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <TriSelect label={t('web.customers.cooperates')} value={doctor.cooperates} onChange={(v) => setDoctor({ ...doctor, cooperates: v })} />
        <TriSelect label={t('web.customers.dealer')} value={doctor.dealer} onChange={(v) => setDoctor({ ...doctor, dealer: v })} />
      </div>
      {canMove && (
        <fieldset className="mb-2 rounded border p-2">
          <legend className="px-1 font-semibold">{t('web.customers.locationTitle')}</legend>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label={t('web.customers.latitude')} placeholder={t('web.customers.latitude')} inputMode="decimal" className="w-40 rounded border px-2 py-1" value={position.latitude} onChange={(e) => setPosition({ ...position, latitude: e.target.value })} />
            <input aria-label={t('web.customers.longitude')} placeholder={t('web.customers.longitude')} inputMode="decimal" className="w-40 rounded border px-2 py-1" value={position.longitude} onChange={(e) => setPosition({ ...position, longitude: e.target.value })} />
            {!positionValid && <span role="alert" className="text-red-700">{t('web.customers.locationInvalid')}</span>}
          </div>
          <p className="my-1 text-xs text-slate-600">{t('web.customers.pickOnMap')}</p>
          <CustomerLocationMap
            position={positionSet && positionValid ? { latitude: lat, longitude: lon } : null}
            canMove
            onPick={(latitude, longitude) => setPosition({ latitude: latitude.toFixed(6), longitude: longitude.toFixed(6) })}
          />
        </fieldset>
      )}
      <div className="space-x-2">
        <button
          className="rounded border px-2 py-1"
          disabled={action.busy || !form.code.trim() || !form.name.trim() || !form.type.trim() || !positionValid}
          onClick={() => void action.run(() => save())}
        >
          {t('web.places.save')}
        </button>
        <button className="rounded border px-2 py-1" onClick={onClose}>
          {t('web.customers.closeHours')}
        </button>
      </div>
    </div>
  )
}

type Tri = '' | 'yes' | 'no'
const tri = (value: boolean | null | undefined): Tri => (value === true ? 'yes' : value === false ? 'no' : '')
const fromTri = (value: Tri): boolean | null => (value === 'yes' ? true : value === 'no' ? false : null)

function typeLabel(type: string): string {
  const key = type === 'MedicalAssistant' ? 'medical_assistant' : type.toLowerCase()
  return ['pharmacy', 'medical_assistant', 'doctor', 'wholesaler', 'other'].includes(key) ? t(`app.type.${key}` as TextKey) : type
}

function TriSelect({ label, value, onChange }: { label: string; value: Tri; onChange: (value: Tri) => void }) {
  return (
    <select aria-label={label} className="rounded border px-2 py-1" value={value} onChange={(e) => onChange(e.target.value as Tri)}>
      <option value="">{label}: {t('web.customers.unset')}</option>
      <option value="yes">{label}: {t('web.customers.yes')}</option>
      <option value="no">{label}: {t('web.customers.no')}</option>
    </select>
  )
}
