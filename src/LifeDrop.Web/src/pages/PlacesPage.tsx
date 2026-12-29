import { confirmAction } from '../components/ask.tsx'
import { ChevronRight, Download, FileUp } from 'lucide-react'
import { Badge } from '../components/Badge.tsx'
import { Field } from '../components/Field.tsx'
import { FormModal } from '../components/Modal.tsx'
import { AddButton, PageHead, Status } from '../components/PageHead.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useCallback, useState, type ChangeEvent, type FormEvent } from 'react'
import { AdminApi, errorMessage, type ImportSummary, type Place, type PlaceKind, type PlaceNames, type Province } from '../api/admin.ts'
import { placesFromCsv } from '../components/csv.ts'
import { PlaceMap } from '../components/PlaceMap.tsx'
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
const namesOf = (p: Place): PlaceNames => ({ name: p.name, nameCkb: p.nameCkb, nameAr: p.nameAr, nameEn: p.nameEn })
const chunk = 1000
const kindText = (kind: PlaceKind) => t(`web.places.kind.${kind}` as TextKey)
// What can be added directly below a place of this kind (below nothing: cities).
const childKinds: Record<PlaceKind | 'root', PlaceKind[]> = { root: ['city'], city: ['neighbourhood'], neighbourhood: ['street', 'alley'], street: ['alley'], alley: [] }

// Places tree (plan step 1.23-b): browse city -> neighbourhood -> street -> alley, add, fix spelling, move, deactivate and
// merge duplicates without any approval step, import a CSV and export the tree for other projects. The server checks
// places.manage on every change.
export function PlacesPage({ admin, showMap = false }: { admin: AdminApi; showMap?: boolean }) {
  const [trail, setTrail] = useState<Place[]>([])
  const current = trail[trail.length - 1] ?? null
  const [showInactive, setShowInactive] = useState(false)
  const [search, setSearch] = useState('')
  const places = useLoad(useCallback(() => admin.places(current?.id ?? null, showInactive, search.trim()), [admin, current?.id, showInactive, search]))
  // Places on the level of the open place: the places below can be moved to any of them.
  const parentOfCurrent = trail.length >= 2 ? trail[trail.length - 2]!.id : null
  const siblings = useLoad(useCallback(() => (current ? admin.places(parentOfCurrent) : Promise.resolve([] as Place[])), [admin, current, parentOfCurrent]))
  const action = useAction(places.reload)
  const provinces = useLoad(useCallback(() => (current ? Promise.resolve([]) : admin.provinces()), [admin, current]))   // only the list of cities has the province choice
  const [view, setView] = useState('places')
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [busyFile, setBusyFile] = useState(false)

  const provinceList = provinces.data ?? []
  const items = places.data ?? []
  const edited = items.find((p) => p.id === editing && p.mergedInto === null)
  // The provinces view changes the province of cities, so the list is read again on the way back.
  const show = (id: string) => {
    setView(id)
    if (id === 'places') {
      places.reload()
      provinces.reload()
    }
  }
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
      if (format === 'csv') downloadText('places.csv', '﻿' + text, 'text/csv;charset=utf-8', true)
      else downloadText('places.json', text, 'application/json')
    } catch (error) {
      setFileError(errorMessage(error))
    }
  }

  const error = action.error ?? places.error ?? fileError
  return (
    <section className="space-y-5 p-6 text-sm">
      <PageHead title={t('web.tab.places')}>
        <span>{/* not a direct label of the row: a row of fields is aligned at the foot */}
          <label className={`tool-button cursor-pointer rounded-[var(--radius-md)] focus-within:outline-2 focus-within:outline-brand-500 ${busyFile ? 'opacity-50' : ''}`} title={t('web.places.importHelp')}>
            <FileUp className="size-4" aria-hidden="true" />{t('web.places.import')}
            <input type="file" className="sr-only" accept=".csv,text/csv" aria-label={t('web.places.import')} disabled={busyFile} onChange={(e) => void onFile(e)} />
          </label>
        </span>
        <button className="tool-button" title={t('web.places.exportHelp')} onClick={() => void exportAs('csv')}><Download className="size-4" aria-hidden="true" />{t('web.places.export')}</button>
        <button className="tool-button" title={t('web.places.exportHelp')} onClick={() => void exportAs('json')}><Download className="size-4" aria-hidden="true" />{t('web.places.exportJson')}</button>
        {view === 'places' && <AddButton label={current ? t('web.places.addUnder', { name: current.name }) : t('web.places.addCity')} onClick={() => setAdding(true)} />}
      </PageHead>
      <details className="text-slate-600">
        <summary className="cursor-pointer">{t('web.places.fileHelp')}</summary>
        <p className="mt-1 max-w-4xl">{t('web.places.importHelp')}</p>
        <p className="mt-1">{t('web.places.exportHelp')}</p>
      </details>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {busyFile && <p className="text-slate-600">{t('web.places.importing')}</p>}
      {summary && <p role="status" className="tile text-green-800">{t('web.places.importResult', { created: summary.created, skipped: summary.skipped })}</p>}

      <Tabs name="places" label={t('web.tab.places')} value={view} onChange={show} items={[{ id: 'places', label: t('web.places.title') }, { id: 'provinces', label: t('web.provinces.title') }]} />
      {view === 'provinces' ? <TabPanel name="places" id="provinces" active><ProvincesPanel admin={admin} /></TabPanel> : (
      <TabPanel name="places" id="places" active className={showMap ? 'grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]' : ''}>
      <div className="min-w-0 space-y-5">
      <nav aria-label={t('web.places.title')} className="flex flex-wrap items-center gap-2 text-base">
        <button className={trail.length === 0 ? 'font-semibold' : 'text-brand-700 underline'} onClick={() => goTo(0)}>
          {t('web.places.allCities')}
        </button>
        {trail.map((place, i) => (
          <span key={place.id} className="flex items-center gap-2">
            <ChevronRight className="size-4 text-slate-500 rtl:rotate-180" aria-hidden="true" />
            <button className={i === trail.length - 1 ? 'font-semibold' : 'text-brand-700 underline'} onClick={() => goTo(i + 1)}>
              {place.name}
            </button>
          </span>
        ))}
      </nav>

      <div className="toolbar">
        <Field wide><input type="search" aria-label={t('web.places.search')} className="rounded border px-2 py-1" value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          {t('web.places.showInactive')}
        </label>
      </div>

      {places.data && items.length === 0 && <p className="text-slate-600">{t('web.places.none')}</p>}
      {items.length > 0 && (
        <div className="table-scroll"><table className="w-full text-start">
          <thead>
            <tr>
              <th>{t('web.places.name')}</th>
              <th>{t('web.places.kind')}</th>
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
                      <button className="font-semibold text-brand-700 underline" aria-label={`${t('web.places.open')} ${place.name}`} onClick={() => open(place)}>
                        {place.name}
                      </button>
                    )}
                    {place.childCount > 0 && <span className="ms-2 text-xs font-normal text-slate-600">{t('web.places.below', { count: place.childCount })}</span>}
                    <span className="flex flex-wrap gap-x-2 text-xs font-normal text-slate-600">
                      {([['web.places.nameCkb', place.nameCkb], ['web.places.nameAr', place.nameAr], ['web.places.nameEn', place.nameEn]] as const).map(([label, name]) => name && <bdi key={label} title={t(label)}>{name}</bdi>)}
                    </span>
                  </td>
                  <td>{kindText(place.kind)}{place.provinceName && <span className="block text-xs text-slate-600">{place.provinceName}</span>}</td>
                  <td>
                    <span className="inline-flex flex-wrap gap-1">
                      <Status value={merged ? 'merged' : place.status}>{merged ? t('web.places.merged') : t(`web.places.status.${place.status}` as TextKey)}</Status>
                      {place.kind === 'city' && place.hidePrices && <Badge tone="warn">{t('web.places.hidePrices')}</Badge>}
                    </span>
                  </td>
                  <td className="space-x-2 text-end whitespace-nowrap">
                    {!merged && (
                      <>
                        <button className="rounded border px-2 py-1" aria-label={`${t('web.places.edit')} ${place.name}`} onClick={() => setEditing(place.id)}>
                          {t('web.places.edit')}
                        </button>
                        <button
                          className="rounded border px-2 py-1"
                          aria-label={`${t(next === 'active' ? 'web.places.activate' : 'web.places.deactivate')} ${place.name}`}
                          disabled={action.busy}
                          onClick={() => void action.run(() => admin.updatePlace(place.id, namesOf(place), next))}
                        >
                          {t(next === 'active' ? 'web.places.activate' : 'web.places.deactivate')}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}
      </div>
      {showMap && <PlaceMap admin={admin} place={current} />}
      </TabPanel>
      )}
      {adding && (
        <FormModal title={current ? t('web.places.addUnder', { name: current.name }) : t('web.places.addCity')} wide onClose={() => setAdding(false)}>
          <NewPlaceForm admin={admin} parent={current} onCreated={places.reload} />
        </FormModal>
      )}
      {edited && (
        <FormModal title={`${t('web.places.edit')} ${edited.name}`} wide onClose={() => setEditing(null)}>
          <PlaceEditor
            key={edited.id}
            admin={admin}
            place={edited}
            provinces={provinceList}
            mergeTargets={items.filter((p) => p.id !== edited.id && p.kind === edited.kind && p.status === 'active')}
            moveTargets={current && edited.kind !== 'city' ? (siblings.data ?? []).filter((p) => p.id !== current.id) : []}
            onChanged={places.reload}
            onClose={() => setEditing(null)}
          />
        </FormModal>
      )}
    </section>
  )
}

// One place: its names; the province and the price switch of a city; and joining it to another one or moving it. The names are saved with the button, the rest at once.
function PlaceEditor({ admin, place, provinces, mergeTargets, moveTargets, onChanged, onClose }: { admin: AdminApi; place: Place; provinces: Province[]; mergeTargets: Place[]; moveTargets: Place[]; onChanged: () => void; onClose: () => void }) {
  const action = useAction(onChanged)
  const [fields, setFields] = useState<NameFields>(toFields(place))
  const [mergeInto, setMergeInto] = useState('')
  const [moveTo, setMoveTo] = useState('')
  const canMerge = place.status === 'active' && mergeTargets.length > 0

  function save(e: FormEvent) {
    e.preventDefault()
    if (fields.name.trim()) void action.run(async () => (await admin.updatePlace(place.id, toNames(fields), place.status), onClose()))
  }

  async function merge() {
    const target = mergeTargets.find((p) => p.id === mergeInto)
    if (!target || !(await confirmAction({ title: t('web.places.merge'), text: t(place.kind === 'city' ? 'web.places.mergeConfirmCity' : 'web.places.mergeConfirm', { name: place.name, target: target.name }), confirm: t('web.places.merge'), danger: true }))) return
    void action.run(async () => (await admin.mergePlace(place.id, target.id), onClose()))
  }

  const options = (list: { id: string; name: string }[]) => list.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
    </option>
  ))
  return (
    <div className="space-y-5 text-sm">
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <NameInputs fields={fields} onChange={setFields} />
        <div className="text-end sm:col-span-2">
          <button type="submit" className="rounded border px-4 py-2" disabled={action.busy || !fields.name.trim()}>
            {t('web.places.save')}
          </button>
        </div>
      </form>
      {place.kind === 'city' && (
        <div className="flex flex-wrap items-center gap-4 border-t pt-4">
          {provinces.length > 0 && (
            <Field><select aria-label={`${t('web.places.provinceOf')} ${place.name}`} className="rounded border px-2 py-1" value={place.provinceId ?? ''} disabled={action.busy} onChange={(e) => void action.run(() => admin.setCityProvince(place.id, e.target.value || null))}>
              <option value="">{t('web.places.newCityNoProvince')}</option>
              {options(provinces)}
            </select></Field>
          )}
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={!!place.hidePrices} disabled={action.busy} onChange={(e) => void action.run(() => admin.setCityHidePrices(place.id, e.target.checked))} />
            {t('web.places.hidePrices')}
          </label>
        </div>
      )}
      {canMerge && (
        <div className="flex flex-wrap items-end gap-3 border-t pt-4">
          <Field><select aria-label={t('web.places.mergeTo', { name: place.name })} className="rounded border px-1 py-1" value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
            <option value="" />
            {options(mergeTargets)}
          </select></Field>
          <button className="rounded border px-3 py-1" aria-label={`${t('web.places.merge')} ${place.name}`} disabled={action.busy || !mergeInto} onClick={merge}>
            {t('web.places.merge')}
          </button>
        </div>
      )}
      {moveTargets.length > 0 && (
        <div className="flex flex-wrap items-end gap-3 border-t pt-4">
          <Field><select aria-label={t('web.places.moveTo', { name: place.name })} className="rounded border px-1 py-1" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
            <option value="" />
            {options(moveTargets)}
          </select></Field>
          <button className="rounded border px-3 py-1" aria-label={`${t('web.places.moveBtn')} ${place.name}`} disabled={action.busy || !moveTo} onClick={() => void action.run(async () => (await admin.updatePlace(place.id, namesOf(place), place.status, moveTo), onClose()))}>
            {t('web.places.moveBtn')}
          </button>
        </div>
      )}
    </div>
  )
}

function NameInputs({ fields, onChange }: { fields: NameFields; onChange: (fields: NameFields) => void }) {
  return ([['name', 'web.places.name'], ['nameCkb', 'web.places.nameCkb'], ['nameAr', 'web.places.nameAr'], ['nameEn', 'web.places.nameEn']] as const).map(([key, label]) => (
    <Field key={key}><input aria-label={t(label)} required={key === 'name'} className="rounded border px-2 py-1" value={fields[key]} onChange={(e) => onChange({ ...fields, [key]: e.target.value })} /></Field>
  ))
}

function NewPlaceForm({ admin, parent, onCreated }: { admin: AdminApi; parent: Place | null; onCreated: () => void }) {
  const action = useAction(onCreated)
  const kinds = childKinds[parent?.kind ?? 'root']
  const [kind, setKind] = useState<PlaceKind | null>(null)
  const [fields, setFields] = useState<NameFields>(emptyFields)
  const [added, setAdded] = useState(false)
  const [provinceId, setProvinceId] = useState('')
  const provinces = useLoad(useCallback(() => (parent ? Promise.resolve([]) : admin.provinces()), [admin, parent]))   // a province is chosen only when adding a city
  const chosen = kind && kinds.includes(kind) ? kind : kinds[0]
  if (!chosen) return null

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!fields.name.trim()) return
    setAdded(false)
    void action.run(async () => {
      await admin.createPlace(parent?.id ?? null, chosen!, toNames(fields), provinceId || undefined)
      setFields(emptyFields)
      setAdded(true)
      setProvinceId('')
    })
  }

  return (
    <form onSubmit={submit} className="grid gap-4 text-sm sm:grid-cols-2">
      <h3>{parent ? t('web.places.addUnder', { name: parent.name }) : t('web.places.addCity')}</h3>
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
      <div className="flex items-center justify-end gap-3 sm:col-span-2">
        {added && <p role="status" className="text-green-800">{t('web.users.updated')}</p>}
        <button type="submit" className="rounded border px-4 py-2" disabled={action.busy || !fields.name.trim() || (!parent && (provinces.data ?? []).length > 0 && !provinceId)}>
          {t('web.places.add')}
        </button>
      </div>
    </form>
  )
}
