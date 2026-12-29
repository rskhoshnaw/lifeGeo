import { useState, type ChangeEvent } from 'react'
import { errorMessage } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { downloadText } from './download.ts'

export interface ImportOutcome { created: number; duplicates: number; errors: { row: number; field: string; code: string }[] }
/** What is different between the lists that can be brought in; `text` is the beginning of the names of its texts. */
export interface ImportKind<Row> { text: 'web.doctorImport' | 'web.customerImport' | 'web.productImport'; file: string; template: string; parse: (text: string) => Row[]; send: (rows: Row[], dryRun: boolean) => Promise<ImportOutcome> }

// Import of a list from a CSV file (plan steps 5.9 and 5.172). The file is checked first (nothing is created); only a clean check can be imported. What exists already is skipped, so the same file can be sent again.
export function FileImport<Row>({ kind, onImported }: { kind: ImportKind<Row>; onImported: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [checked, setChecked] = useState<ImportOutcome | null>(null)
  const [done, setDone] = useState<ImportOutcome | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const own = (name: 'title' | 'hint' | 'file' | 'badFile' | 'checked' | 'import' | 'done', values?: Record<string, string>) => t(`${kind.text}.${name}` as TextKey, values)

  async function run(dryRun: boolean, data: Row[]) {
    setBusy(true)
    setError(null)
    try {
      const result = await kind.send(data, dryRun)
      if (dryRun || result.errors.length > 0) setChecked(result)
      else {
        setDone(result)
        setRows(null)
        setChecked(null)
        onImported()
      }
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setDone(null)
    setChecked(null)
    const parsed = kind.parse(await file.text())
    if (parsed.length === 0) {
      setRows(null)
      return setError(own('badFile'))
    }
    setRows(parsed)
    await run(true, parsed)
  }

  const clean = checked !== null && checked.errors.length === 0

  return (
    <div className="space-y-2 rounded border p-3 text-sm">
      <h3 className="font-semibold">{own('title')}</h3>
      <p className="text-slate-600">{own('hint')}</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <input type="file" accept=".csv,text/csv" aria-label={own('file')} disabled={busy} onChange={(e) => void onFile(e)} />
        <button className="rounded border px-2 py-1" onClick={() => downloadText(kind.file, '\ufeff' + kind.template, 'text/csv;charset=utf-8', true)}>
          {t('web.doctorImport.template')}
        </button>
      </div>
      {checked && checked.errors.length > 0 && (
        <div>
          <p role="alert" className="text-red-700">{t('web.doctorImport.errors', { count: String(checked.errors.length) })}</p>
          <ul className="list-disc ps-5">
            {checked.errors.slice(0, 50).map((x, i) => (
              <li key={i}>{t('web.doctorImport.error', { row: String(x.row), field: x.field, code: x.code })}</li>
            ))}
          </ul>
        </div>
      )}
      {clean && rows && (
        <div className="flex flex-wrap items-center gap-3">
          <span>{own('checked', { created: String(checked.created), duplicates: String(checked.duplicates) })}</span>
          <button className="rounded border px-3 py-1" disabled={busy || checked.created === 0} onClick={() => void run(false, rows)}>
            {own('import')}
          </button>
        </div>
      )}
      {done && <p role="status">{own('done', { created: String(done.created), duplicates: String(done.duplicates) })}</p>}
    </div>
  )
}
