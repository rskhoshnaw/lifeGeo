import { useCallback, useState } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { builtInText, currentLang, isRtl, languages, t, textKeys, type Lang, type TextKey, type TextOverrides } from '../i18n.ts'
import { Badge } from '../components/Badge.tsx'
import { Field } from '../components/Field.tsx'
import { PageHead } from '../components/PageHead.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'

const shown = 50
const marks = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join()

// The company's own words for any text of the panel and the app, in every language (plan step 5.123).
export function WordingPage({ admin, onSaved }: { admin: AdminApi; onSaved: (texts: TextOverrides) => void }) {
  const [lang, setLang] = useState<Lang>(currentLang())
  const [search, setSearch] = useState('')
  const [onlyChanged, setOnlyChanged] = useState(false)
  const wording = useLoad(useCallback(() => admin.companyWording(), [admin]))
  const [saved, setSaved] = useState<TextOverrides | null>(null)
  const texts: TextOverrides = saved ?? wording.data?.texts ?? {}
  const action = useAction(() => {})

  const needle = search.trim().toLocaleLowerCase()
  const found = textKeys.filter(
    (key) =>
      (!onlyChanged || texts[key]?.[lang]) &&
      (!needle || [key, builtInText(key, lang), builtInText(key, 'en'), texts[key]?.[lang] ?? ''].some((x) => x.toLocaleLowerCase().includes(needle))),
  )

  function save(key: TextKey, value: string) {
    const next = { ...texts[key], [lang]: value.trim() }
    if (!next[lang]) delete next[lang]
    void action.run(async () => {
      await admin.setCompanyWording(key, next)
      const all = { ...texts, [key]: next }
      if (Object.keys(next).length === 0) delete all[key]
      setSaved(all)
      onSaved(all)
    })
  }

  return (
    <section className="space-y-5 p-4 lg:p-6">
      <PageHead title={t('web.wording.title')} note={t('web.wording.help')} />
      <Tabs name="wording" label={t('web.wording.title')} value={onlyChanged ? 'changed' : 'all'} onChange={(id) => setOnlyChanged(id === 'changed')} items={[
        { id: 'all', label: t('web.devices.all') },
        { id: 'changed', label: t('web.wording.onlyChanged'), count: wording.data ? textKeys.filter((key) => texts[key]?.[lang]).length : null },
      ]} />
      <div className="toolbar">
        <Field wide><input type="search" aria-label={t('web.wording.search')} value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
        <Field><select aria-label={t('web.language')} value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
          {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
        </select></Field>
      </div>
      {(wording.error || action.error) && <p role="alert" className="text-sm text-red-700">{wording.error ?? action.error}</p>}
      <TabPanel name="wording" id={onlyChanged ? 'changed' : 'all'} active className="space-y-4">
        {wording.data && found.length === 0 && <p className="panel p-6 text-slate-600">{t('web.wording.none')}</p>}
        {wording.data && found.length > 0 && (
          <ul className="panel divide-y divide-slate-200">
            {found.slice(0, shown).map((key) => (
              <WordingRow key={`${key}-${lang}`} textKey={key} lang={lang} own={texts[key]?.[lang] ?? ''} busy={action.busy} onSave={(value) => save(key, value)} />
            ))}
          </ul>
        )}
        {found.length > shown && <p className="text-sm text-slate-600">{t('web.wording.more', { count: found.length - shown })}</p>}
      </TabPanel>
    </section>
  )
}

// The original on the reading side, the company's own text beside it; under it on a phone.
function WordingRow({ textKey, lang, own, busy, onSave }: { textKey: TextKey; lang: Lang; own: string; busy: boolean; onSave: (value: string) => void }) {
  const [value, setValue] = useState(own)
  const original = builtInText(textKey, lang)
  const broken = value.trim() !== '' && marks(value) !== marks(original)
  const dir = isRtl(lang) ? 'rtl' : 'ltr'
  return (
    <li className="grid items-center gap-3 p-4 text-sm lg:grid-cols-2 lg:gap-6">
      <div className="min-w-0 space-y-0.5">
        <p className="flex flex-wrap items-center gap-2">
          <bdi dir={dir} lang={lang} className="font-medium">{original}</bdi>
          {own && <Badge tone="good">{t('web.wording.changed')}</Badge>}
        </p>
        {lang !== 'en' && <p><bdi dir="ltr" lang="en" className="text-slate-600">{builtInText(textKey, 'en')}</bdi></p>}
        <p><bdi dir="ltr" className="text-xs text-slate-500">{textKey}</bdi></p>
      </div>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap gap-2">
          <input
            aria-label={`${t('web.wording.own')}: ${original}`}
            aria-invalid={broken}
            className="min-w-48 flex-1"
            dir={dir}
            lang={lang}
            maxLength={300}
            placeholder={t('web.wording.own')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button className="bg-brand-700 px-4 py-1 text-white" disabled={busy || broken || value.trim() === own} onClick={() => onSave(value)}>
            {t('web.wording.save')}
          </button>
          {own && (
            <button className="rounded border px-3 py-1" disabled={busy} onClick={() => { setValue(''); onSave('') }}>
              {t('web.wording.reset')}
            </button>
          )}
        </div>
        {broken && <p role="alert" className="text-red-700">{t('web.wording.marks')}</p>}
      </div>
    </li>
  )
}
