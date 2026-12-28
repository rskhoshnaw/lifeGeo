import { Field } from '../components/Field.tsx'
import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Block } from '../components/Planned.tsx'
import { Loaded } from '../components/States.tsx'
import { Views } from '../components/Tabs.tsx'
import { useCallback, useState, type ChangeEvent, type FormEvent } from 'react'
import { AdminApi, errorMessage, type ImportSummary, type Place, type PlaceKind, type PlaceNames } from '../api/admin.ts'
import { placesFromCsv } from '../components/csv.ts'
import { ProvincesPanel } from '../components/ProvincesPanel.tsx'
import { downloadText } from '../components/download.ts'
import { useAction, useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

// The four name fields as typed (not trimmed while typing: a space between two words must stay), and as sent to the server.
interface NameFields {
  name: string
  nameCkb: string
  nameAr: string
  nameEn: string
}
const emptyFields: NameFields = { name: '', nameCkb: '', nameAr: '', nameEn: '' }
const toFields = (n: PlaceNames): NameFields => ({ name: n.name, nameCkb: n.nameCkb ?? '', nameAr: n.nameAr ?? '', nameEn: n.nameEn ?? '' })
const toNames = (f: NameFields): PlaceNames => ({ name: f.name.trim(), nameCkb: f.nameCkb.trim() || null, nameAr: f.nameAr.trim() || null, nameEn: f.nameEn.trim() || null })
const chunk = 1000
const kindText = (kind: PlaceKind) => t(`web.places.kind.${kind}` as TextKey)
// What can be added directly below a place of this kind (below nothing: cities).
const childKinds: Record<PlaceKind | 'root', PlaceKind[]> = { root: ['city'], city: ['neighbourhood'], neighbourhood: ['street', 'alley'], street: ['alley'], alley: [] }

// Places tree (plan step 1.23-b): browse city -> neighbourhood -> street -> alley, add, fix spelling, move, deactivate and
// merge duplicates without any approval step, import a CSV and export the tree for other projects. The server checks
// places.manage on every change.
export function PlacesPage({ admin }: { admin: AdminApi }) {
  const [trail, setTrail] = useState<Place[]>([])
  const current = trail[trail.length - 1] ?? null
  const [showInactive, setShowInactive] = useState(false)
  const [search, setSearch] = useState('')
  const places = useLoad(useCallback(() => admin.places(current?.id ?? null, showInactive, search.trim()), [admin, current?.id, showInactive, search]))
  // Places on the level of the open place: the places below can be moved to any of them.
  const parentOfCurrent = trail.length >= 2 ? trail[trail.length - 2]!.id : null
  const siblings = useLoad(useCallback(() => (current ? admin.places(parentOfCurrent) : Promise.resolve([] as Place[])), [admin, current, parentOfCurrent]))
  const action = useAction(places.reload)
  const provinces = useLoad(useCallback(() => (current ? Promise.resolve([]) : admin.provinces()), [admin, current]))
  const provinceList = provinces.data ?? []   // only the list of cities has the province choice
  const [editing, setEditing] = useState<{ id: string; fields: NameFields } | null>(null)
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [busyFile, setBusyFile] = useState(false)

  const items = places.data ?? []
  const open = (place: Place) => {
    setTrail([...trail, place])
    setEditing(null)
    setSearch('')
  }
  const goTo = (depth: number) => {
    setTrail(trail.slice(0, depth))
    setEditing(null)
    setSearch('')
  }

  const mergeTargets = (place: Place) => items.filter((p) => p.id !== place.id && p.kind === place.kind && p.status === 'active')
  const moveTargets = (siblings.data ?? []).filter((p) => p.id !== current?.id)

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setSummary(null)
    setFileError(null)
    const rows = placesFromCsv(await file.text())
    if (rows.length === 0) return setFileError(t('web.places.importBadFile'))
    setBusyFile(true)
    try {
      const total: ImportSummary = { created: 0, skipped: 0 }
      for (let i = 0; i < rows.length; i += chunk) {
        const part = await admin.importPlaces(rows.slice(i, i + chunk))
        total.created += part.created
        total.skipped += part.skipped
      }
      setSummary(total)
      places.reload()
    } catch (error) {
      setFileError(errorMessage(error))
    } finally {
      setBusyFile(false)
    }
  }

  async function exportAs(format: 'csv' | 'json') {
    setFileError(null)
    try {
      const text = await admin.exportPlaces(format, showInactive)
      if (format === 'csv') downloadText('places.csv', '﻿' + text, 'text/csv;charset=utf-8')
      else downloadText('places.json', text, 'application/json')
    } catch (error) {
      setFileError(errorMessage(error))
    }
  }

  const [added, setAdded] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  // The place that one of the row windows is about: its names, or where it moves or is merged to.
  const [target, setTarget] = useState<{ place: Place; act: 'merge' | 'move' } | null>(null)
  const names = (place: Place): PlaceNames => ({ name: place.name, nameCkb: place.nameCkb, nameAr: place.nameAr, nameEn: place.nameEn })
  const isCities = current === null
  const canAdd = childKinds[current?.kind ?? 'root'].length > 0

  const tree = () => (
    <div className="space-y-4">
      {added && <p role="status" className="tile text-green-800">{t('web.places.added', { name: added })}</p>}
      {!editing && !target && action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label={t('web.places.title')} className="flex flex-wrap items-center gap-2 text-base">
          <button className={trail.length === 0 ? 'font-semibold' : 'underline'} onClick={() => goTo(0)}>
            {t('web.places.allCities')}
          </button>
          {trail.map((place, i) => (
            <span key={place.id} className="flex items-center gap-2">
              <span aria-hidden="true">›</span>
              <button className={i === trail.length - 1 ? 'font-semibold' : 'underline'} onClick={() => goTo(i + 1)}>
                {place.name}
              </button>
            </span>
          ))}
        </nav>
        {canAdd && <AddButton label={current ? t('web.places.addUnder', { name: current.name }) : t('web.places.addCity')} onClick={() => { setAdded(null); setAdding(true) }} />}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Field><input type="search" aria-label={t('web.places.search')} value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          {t('web.places.showInactive')}
        </label>
      </div>

      <Loaded load={places} none={t('web.places.none')}>{() => (
        <div className="table-scroll"><table className="w-full">
          <thead>
            <tr>
              <th>{t('web.places.name')}</th>
              <th>{t('web.places.kind')}</th>
              <th>{t('web.places.nameCkb')}</th>
              <th>{t('web.places.nameAr')}</th>
              <th>{t('web.places.nameEn')}</th>
              <th>{t('web.places.count')}</th>
              {isCities && <th>{t('web.provinces.province')}</th>}
              {isCities && <th>{t('web.places.hidePrices')}</th>}
              <th>{t('web.places.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((place) => {
              const merged = place.mergedInto !== null
              const next: 'active' | 'inactive' = place.status === 'inactive' ? 'active' : 'inactive'
              return (
                <tr key={place.id}>
                  <td>
                    {place.kind === 'alley' || merged ? (
                      place.name
                    ) : (
                      <button className="font-semibold text-brand-700 hover:underline" aria-label={`${t('web.places.open')} ${place.name}`} onClick={() => open(place)}>
                        {place.name}
                      </button>
                    )}
                  </td>
                  <td>{kindText(place.kind)}</td>
                  <td>{place.nameCkb ?? '—'}</td>
                  <td>{place.nameAr ?? '—'}</td>
                  <td>{place.nameEn ?? '—'}</td>
                  <td>{place.childCount}</td>
                  {isCities && (
                    <td>
                      {!merged && provinceList.length > 0 ? (
                        <select aria-label={`${t('web.places.provinceOf')} ${place.name}`} value={place.provinceId ?? ''} disabled={action.busy} onChange={(e) => void action.run(() => admin.setCityProvince(place.id, e.target.value || null))}>
                          <option value="">{t('web.places.newCityNoProvince')}</option>
                          {provinceList.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      ) : (place.provinceName ?? '—')}
                    </td>
                  )}
                  {isCities && <td>{!merged && <input type="checkbox" aria-label={`${t('web.places.hidePrices')}: ${place.name}`} checked={!!place.hidePrices} disabled={action.busy} onChange={(e) => void action.run(() => admin.setCityHidePrices(place.id, e.target.checked))} />}</td>}
                  <td><Status value={merged ? 'superseded' : place.status}>{merged ? t('web.places.merged') : t(`web.places.status.${place.status}` as TextKey)}</Status></td>
                  <td>
                    {!merged && (
                      <div className="flex justify-end gap-2">
                        <button className="border px-2 py-1" aria-label={`${t('web.places.edit')} ${place.name}`} onClick={() => setEditing({ id: place.id, fields: toFields(names(place)) })}>{t('web.places.edit')}</button>
                        {place.status === 'active' && mergeTargets(place).length > 0 && <button className="border px-2 py-1" aria-label={`${t('web.places.merge')} ${place.name}`} onClick={() => setTarget({ place, act: 'merge' })}>{t('web.places.merge')}</button>}
                        {current && place.kind !== 'city' && moveTargets.length > 0 && <button className="border px-2 py-1" aria-label={`${t('web.places.moveBtn')} ${place.name}`} onClick={() => setTarget({ place, act: 'move' })}>{t('web.places.moveBtn')}</button>}
                        <button className="border px-2 py-1" aria-label={`${t(next === 'active' ? 'web.places.activate' : 'web.places.deactivate')} ${place.name}`} disabled={action.busy} onClick={() => void action.run(() => admin.updatePlace(place.id, names(place), next))}>
                          {t(next === 'active' ? 'web.places.activate' : 'web.places.deactivate')}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}</Loaded>
    </div>
  )

  const files = () => (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block title={t('web.places.import')} hint={busyFile ? t('web.places.importing') : t('web.places.importHelp')}>
        {fileError && <p role="alert" className="mb-3 text-red-700">{fileError}</p>}
        <input type="file" accept=".csv,text/csv" aria-label={t('web.places.import')} disabled={busyFile} onChange={(e) => void onFile(e)} />
        {summary && <p role="status" className="tile mt-3 text-green-800">{t('web.places.importResult', { created: summary.created, skipped: summary.skipped })}</p>}
      </Block>
      <Block title={t('web.places.exportTitle')} hint={t('web.places.exportHelp')}>
        <div className="flex flex-wrap gap-2">
          <button className="tool-button" onClick={() => void exportAs('csv')}>{t('web.places.export')}</button>
          <button className="tool-button" onClick={() => void exportAs('json')}>{t('web.places.exportJson')}</button>
        </div>
      </Block>
    </div>
  )

  const edited = items.find((p) => p.id === editing?.id)
  return (
    <section className="space-y-6 p-6 text-sm">
      <PageHead title={t('web.places.title')} />
      <Views name="places" label={t('web.places.title')} items={[
        { id: 'tree', label: t('web.places.tabTree'), content: tree },
        { id: 'provinces', label: t('web.provinces.title'), content: () => <ProvincesPanel admin={admin} onChanged={() => { provinces.reload(); places.reload() }} /> },
        { id: 'files', label: t('web.places.tabFiles'), content: files },
      ]} />

      {adding && (
        <FormModal title={current ? t('web.places.addUnder', { name: current.name }) : t('web.places.addCity')} wide onClose={() => setAdding(false)}>
          <NewPlaceForm admin={admin} parent={current} onCreated={(name) => { setAdded(name); setAdding(false); places.reload() }} />
        </FormModal>
      )}
      {editing && edited && (
        <FormModal title={`${t('web.places.edit')} · ${edited.name}`} wide onClose={() => setEditing(null)}>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
            e.preventDefault()
            void action.run(async () => {
              await admin.updatePlace(edited.id, toNames(editing.fields), edited.status as 'active' | 'inactive')
              setEditing(null)
            })
          }}>
            {action.error && <p role="alert" className="text-red-700 sm:col-span-2">{action.error}</p>}
            <NameInputs fields={editing.fields} onChange={(fields) => setEditing({ id: edited.id, fields })} />
            <div className="flex justify-end gap-2 sm:col-span-2">
              <button type="button" className="border px-4 py-2" onClick={() => setEditing(null)}>{t('web.places.cancelEdit')}</button>
              <button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !editing.fields.name.trim()}>{t('web.places.save')}</button>
            </div>
          </form>
        </FormModal>
      )}
      {target && (
        <TargetForm key={target.place.id} place={target.place} act={target.act} options={target.act === 'merge' ? mergeTargets(target.place) : moveTargets} busy={action.busy} error={action.error} onClose={() => setTarget(null)}
          onDone={(to) => void action.run(async () => {
            await (target.act === 'merge' ? admin.mergePlace(target.place.id, to) : admin.updatePlace(target.place.id, names(target.place), target.place.status as 'active' | 'inactive', to))
            setTarget(null)
          })} />
      )}
    </section>
  )
}

// Where a place goes: a duplicate into the kept one (the window says what moves along), or a place to another parent.
function TargetForm({ place, act, options, busy, error, onDone, onClose }: { place: Place; act: 'merge' | 'move'; options: Place[]; busy: boolean; error: string | null; onDone: (to: string) => void; onClose: () => void }) {
  const [to, setTo] = useState('')
  const chosen = options.find((p) => p.id === to)
  const title = t(act === 'merge' ? 'web.places.mergeTo' : 'web.places.moveTo', { name: place.name })
  return (
    <FormModal title={title} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (to) onDone(to) }}>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <Field wide><select aria-label={title} value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="" />
          {options.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></Field>
        {act === 'merge' && chosen && <p role="note" className="rounded-md bg-amber-100 px-4 py-3 text-amber-800">{t(place.kind === 'city' ? 'web.places.mergeConfirmCity' : 'web.places.mergeConfirm', { name: place.name, target: chosen.name })}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="border px-4 py-2" onClick={onClose}>{t('web.places.cancelEdit')}</button>
          <button type="submit" className={`px-4 py-2 text-white ${act === 'merge' ? 'bg-red-700' : 'bg-brand-700'}`} disabled={busy || !to}>{t(act === 'merge' ? 'web.places.merge' : 'web.places.moveBtn')}</button>
        </div>
      </form>
    </FormModal>
  )
}

function NameInputs({ fields, onChange }: { fields: NameFields; onChange: (fields: NameFields) => void }) {
  const input = (aria: TextKey, key: keyof NameFields) => <Field><input aria-label={t(aria)} value={fields[key]} onChange={(e) => onChange({ ...fields, [key]: e.target.value })} /></Field>
  return (
    <>
      {input('web.places.name', 'name')}
      {input('web.places.nameCkb', 'nameCkb')}
      {input('web.places.nameAr', 'nameAr')}
      {input('web.places.nameEn', 'nameEn')}
    </>
  )
}

function NewPlaceForm({ admin, parent, onCreated }: { admin: AdminApi; parent: Place | null; onCreated: (name: string) => void }) {
  const action = useAction()
  const kinds = childKinds[parent?.kind ?? 'root']
  const [kind, setKind] = useState<PlaceKind | null>(null)
  const [fields, setFields] = useState<NameFields>(emptyFields)
  const [provinceId, setProvinceId] = useState('')
  const provinces = useLoad(useCallback(() => (parent ? Promise.resolve([]) : admin.provinces()), [admin, parent]))   // a province is chosen only when adding a city
  const chosen = kind && kinds.includes(kind) ? kind : kinds[0]
  if (!chosen) return null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!fields.name.trim()) return
    void action.run(async () => {
      await admin.createPlace(parent?.id ?? null, chosen!, toNames(fields), provinceId || undefined)
      onCreated(fields.name.trim())
    })
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      {action.error && <p role="alert" className="text-red-700 sm:col-span-2">{action.error}</p>}
      {kinds.length > 1 && (
        <Field><select aria-label={t('web.places.kind')} className="rounded border px-2 py-1" value={chosen} onChange={(e) => setKind(e.target.value as PlaceKind)}>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {kindText(k)}
            </option>
          ))}
        </select></Field>
      )}
      <NameInputs fields={fields} onChange={setFields} />
      {!parent && (provinces.data ?? []).length > 0 && (
        <Field><select aria-label={t('web.places.newCityProvince')} required className="rounded border px-2 py-1" value={provinceId} onChange={(e) => setProvinceId(e.target.value)}>
          <option value="">{t('web.places.chooseProvince')}</option>
          {(provinces.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select></Field>
      )}
      <div className="text-end sm:col-span-2"><button type="submit" className="bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !fields.name.trim() || (!parent && (provinces.data ?? []).length > 0 && !provinceId)}>
        {t('web.places.add')}
      </button></div>
    </form>
  )
}
