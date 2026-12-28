import { useCallback, useState } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { builtInText, currentLang, isRtl, languages, t, textKeys, type Lang, type TextKey, type TextOverrides } from '../i18n.ts'
import { PageHead } from '../components/PageHead.tsx'
import { Empty, Skeleton } from '../components/States.tsx'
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
    <section className="space-y-6 p-6">
      <PageHead title={t('web.wording.title')} />
      <p className="text-sm text-slate-600">{t('web.wording.help')}</p>
      {(wording.error || action.error) && <p role="alert" className="text-sm text-red-700">{wording.error ?? action.error}</p>}
      <div className="panel flex flex-wrap items-end gap-4 p-5 text-sm">
        <label>
          {t('web.language')}
          <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
            {languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('web.wording.search')}
          <input value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
          {t('web.wording.onlyChanged')}
        </label>
      </div>
      {!wording.data && !wording.error && <Skeleton />}
      {wording.data && found.length === 0 && <Empty text={t('web.wording.nothing')} />}
      {wording.data && (
        <ul className="space-y-3">
          {found.slice(0, shown).map((key) => (
            <WordingRow key={`${key}-${lang}`} textKey={key} lang={lang} own={texts[key]?.[lang] ?? ''} busy={action.busy} onSave={(value) => save(key, value)} />
          ))}
        </ul>
      )}
      {found.length > shown && <p className="text-sm text-slate-600">{t('web.wording.more', { count: found.length - shown })}</p>}
    </section>
  )
}

function WordingRow({ textKey, lang, own, busy, onSave }: { textKey: TextKey; lang: Lang; own: string; busy: boolean; onSave: (value: string) => void }) {
  const [value, setValue] = useState(own)
  const original = builtInText(textKey, lang)
  const broken = value.trim() !== '' && marks(value) !== marks(original)
  return (
    <li className="panel p-4 text-sm">
      <p dir={isRtl(lang) ? 'rtl' : 'ltr'} lang={lang}>
        {original}
      </p>
      {lang !== 'en' && (
        <p dir="ltr" lang="en" className="text-slate-500">
          {builtInText(textKey, 'en')}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          aria-label={`${t('web.wording.own')}: ${original}`}
          className="min-w-64 flex-1 rounded border px-2 py-1"
          dir={isRtl(lang) ? 'rtl' : 'ltr'}
          lang={lang}
          maxLength={300}
          placeholder={t('web.wording.own')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button className="rounded bg-brand-700 px-3 py-1 text-white disabled:opacity-50" disabled={busy || broken || value.trim() === own} onClick={() => onSave(value)}>
          {t('web.wording.save')}
        </button>
        {own && (
          <button className="rounded border px-3 py-1" disabled={busy} onClick={() => { setValue(''); onSave('') }}>
            {t('web.wording.reset')}
          </button>
        )}
      </div>
      {broken && <p className="text-red-700">{t('web.wording.marks')}</p>}
    </li>
  )
}
