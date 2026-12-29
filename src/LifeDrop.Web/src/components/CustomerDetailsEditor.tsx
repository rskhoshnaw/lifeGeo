import { confirmAction } from './ask.tsx'
import { useEffect, useId, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { AdminApi, customerTypes, doctorClasses, doctorSpecialties, type Customer } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { CustomerLocationMap } from './CustomerLocationMap.tsx'
import { Field } from './customerParts.tsx'
import { typeLabel } from './customerText.ts'
import { PhoneOwners } from './PhoneOwners.tsx'
import { PlaceCascade } from './PlaceCascade.tsx'
import { TabPanel, Tabs } from './Tabs.tsx'
import { WhatsAppConsent } from './WhatsAppConsent.tsx'
import { useAction } from './useLoad.ts'

// Everything about one customer in one form (plan step 4.11, extended in 5.106 at the owner's request): type, code and name; phone, second phone, contact person, address, note; the place (city down
// to the alley); cooperates and dealer for EVERY type; the doctor fields for a doctor; and the position (latitude and longitude, or a click on the map). Saving sends each part only when it changed
// (the type, code and name always, as before); the server checks the permission and the customer's area for each part again. Saving closes the editor and reloads the list.
// Step 5.144: a page of its own with three tabs (a long form is never a box under a list). The tabs stay mounted, so nothing typed is lost by changing them, and leaving with unsaved changes asks first.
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

  const now = JSON.stringify([form, contact, path, doctor])
  const [saved] = useState(now)   // what the form started with
  const close = async () => {
    if ((now !== saved || positionChanged) && !(await confirmAction({ title: t('web.customers.discard'), confirm: t('web.ask.leave'), danger: true }))) return
    onClose()
  }
  const id = useId()
  const [tab, setTab] = useState('basics')
  const text = (key: keyof typeof contact, label: TextKey, max: number, className = '') => (
    <Field id={id + key} label={t(label)} className={className}><input id={id + key} maxLength={max} value={contact[key]} onChange={(e) => setContact({ ...contact, [key]: e.target.value })} /></Field>
  )

  return (
    <section className="dash mx-auto max-w-4xl space-y-4 text-sm" aria-label={t('web.customers.editTitle', { customer: `${customer.code} · ${customer.name}` })}>
      <div className="flex items-center gap-2">
        <button type="button" className="icon-button" aria-label={t('web.c360.back')} title={t('web.c360.back')} onClick={close}><ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" /></button>
        <h2 className="text-xl font-bold">{t('web.customers.editTitle', { customer: `${customer.code} · ${customer.name}` })}</h2>
      </div>
      <div className="panel">
        <div className="px-4 pt-2">
          <Tabs name="customer-edit" label={t('web.customers.edit')} value={tab} onChange={setTab} items={[
            { id: 'basics', label: t('web.customers.tabBasics') },
            { id: 'contact', label: t('web.customers.tabContact') },
            { id: 'place', label: t('web.customers.tabPlace') },
          ]} />
        </div>
        <TabPanel name="customer-edit" id="basics" active={tab === 'basics'} className="space-y-5 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={id + 'name'} label={t('web.customers.name')} className="sm:col-span-2"><input id={id + 'name'} required maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field id={id + 'code'} label={t('web.customers.code')}><input id={id + 'code'} required maxLength={50} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
            <Field id={id + 'type'} label={t('web.customers.type')}>
              <select id={id + 'type'} value={typeOptions.find((x) => x.toLowerCase() === form.type.toLowerCase()) ?? form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                {typeOptions.map((x) => <option key={x} value={x}>{typeLabel(x)}</option>)}
              </select>
            </Field>
            <TriSelect id={id + 'coop'} label={t('web.customers.cooperates')} value={doctor.cooperates} onChange={(v) => setDoctor({ ...doctor, cooperates: v })} />
            <TriSelect id={id + 'deal'} label={t('web.customers.dealer')} value={doctor.dealer} onChange={(v) => setDoctor({ ...doctor, dealer: v })} />
          </div>
          {isDoctor && (
            <fieldset className="tile">
              <legend className="px-1 font-semibold">{t('web.customers.doctorTitle')}</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id={id + 'clinic'} label={t('web.customers.clinic')} className="sm:col-span-2"><input id={id + 'clinic'} maxLength={150} value={doctor.clinicName} onChange={(e) => setDoctor({ ...doctor, clinicName: e.target.value })} /></Field>
                <Field id={id + 'spec'} label={t('web.customers.specialty')}>
                  <select id={id + 'spec'} value={doctor.specialty} onChange={(e) => setDoctor({ ...doctor, specialty: e.target.value })}>
                    <option value="">{t('web.customers.unset')}</option>
                    {doctorSpecialties.map((x) => <option key={x} value={x}>{t(`specialty.${x}` as TextKey)}</option>)}
                  </select>
                </Field>
                <Field id={id + 'class'} label={t('web.customers.class')}>
                  <select id={id + 'class'} value={doctor.customerClass} onChange={(e) => setDoctor({ ...doctor, customerClass: e.target.value })}>
                    <option value="">{t('web.customers.unset')}</option>
                    {doctorClasses.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </Field>
              </div>
            </fieldset>
          )}
        </TabPanel>
        <TabPanel name="customer-edit" id="contact" active={tab === 'contact'} className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {text('phone', 'web.customers.phone', 40)}
            {text('phone2', 'web.customers.phone2', 40)}
            <div className="space-y-2 empty:hidden sm:col-span-2"><PhoneOwners admin={admin} phone={contact.phone} except={customer.id} /><PhoneOwners admin={admin} phone={contact.phone2} except={customer.id} /></div>
            {text('contactName', 'web.customers.contactName', 100, 'sm:col-span-2')}
            {text('address', 'web.customers.address', 300, 'sm:col-span-2')}
            {text('notes', 'web.customers.notes', 500, 'sm:col-span-2')}
          </div>
          {tab === 'contact' && <WhatsAppConsent admin={admin} customerId={customer.id} />}
        </TabPanel>
        <TabPanel name="customer-edit" id="place" active={tab === 'place'} className="space-y-5 p-5">
          <div className="flex flex-wrap gap-4"><PlaceCascade admin={admin} path={path} showLabels onChange={setPath} /></div>
          {canMove && (
            <fieldset className="tile">
              <legend className="px-1 font-semibold">{t('web.customers.locationTitle')}</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id={id + 'lat'} label={t('web.customers.latitude')}><input id={id + 'lat'} inputMode="decimal" dir="ltr" value={position.latitude} onChange={(e) => setPosition({ ...position, latitude: e.target.value })} /></Field>
                <Field id={id + 'lon'} label={t('web.customers.longitude')}><input id={id + 'lon'} inputMode="decimal" dir="ltr" value={position.longitude} onChange={(e) => setPosition({ ...position, longitude: e.target.value })} /></Field>
              </div>
              <p className="my-2 text-xs text-slate-600">{t('web.customers.pickThenSave')}</p>
              {tab === 'place' && (
                <CustomerLocationMap
                  position={positionSet && positionValid ? { latitude: lat, longitude: lon } : null}
                  canMove
                  onPick={(latitude, longitude) => setPosition({ latitude: latitude.toFixed(6), longitude: longitude.toFixed(6) })}
                />
              )}
            </fieldset>
          )}
        </TabPanel>
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-b-xl border-t bg-white px-5 py-3">
          {(action.error || !positionValid) && <p role="alert" className="me-auto text-red-700">{action.error ?? t('web.customers.locationInvalid')}</p>}
          <button type="button" className="border px-4 py-2" onClick={close}>{t('web.dash.cancel')}</button>
          <button type="button" className="bg-brand-700 px-5 py-2 text-white" disabled={action.busy || !form.code.trim() || !form.name.trim() || !form.type.trim() || !positionValid} onClick={() => void action.run(() => save())}>{t('web.places.save')}</button>
        </div>
      </div>
    </section>
  )
}

type Tri = '' | 'yes' | 'no'
const tri = (value: boolean | null | undefined): Tri => (value === true ? 'yes' : value === false ? 'no' : '')
const fromTri = (value: Tri): boolean | null => (value === 'yes' ? true : value === 'no' ? false : null)

function TriSelect({ id, label, value, onChange }: { id: string; label: string; value: Tri; onChange: (value: Tri) => void }) {
  return (
    <Field id={id} label={label}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as Tri)}>
        <option value="">{t('web.customers.unset')}</option>
        <option value="yes">{t('web.customers.yes')}</option>
        <option value="no">{t('web.customers.no')}</option>
      </select>
    </Field>
  )
}
