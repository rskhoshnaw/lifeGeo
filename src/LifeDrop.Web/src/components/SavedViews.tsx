import { useCallback, useState } from 'react'
import { BookmarkPlus, Trash2 } from 'lucide-react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { ask } from './ask.tsx'
import { Field } from './Field.tsx'
import { useAction, useLoad } from './useLoad.ts'

/** The filters of a list under a name (plan step 5.175), kept on the server for this user alone. `value` null: nothing is filtered, so there is nothing to keep. */
export function SavedViews<F extends object>({ admin, page, value, onApply }: { admin: AdminApi; page: string; value: F | null; onApply: (filters: F) => void }) {
  const views = useLoad(useCallback(() => admin.savedViews(page).catch(() => []), [admin, page]))
  const action = useAction(views.reload)
  const [chosen, setChosen] = useState('')
  const rows = views.data ?? []
  const view = rows.find((v) => v.id === chosen)
  async function keep() {
    const answer = await ask({ title: t('web.views.save'), confirm: t('web.places.save'), fields: [{ label: t('web.views.name'), required: true, maxLength: 60, initial: view?.name }] })
    if (!answer) return
    const id = crypto.randomUUID()
    void action.run(() => admin.saveView(id, page, answer[0]!.trim(), value!)).then(() => setChosen(''))
  }
  if (rows.length === 0 && !value) return null
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      {rows.length > 0 && (
        <Field><select aria-label={t('web.views.title')} value={view ? chosen : ''} onChange={(e) => { setChosen(e.target.value); const next = rows.find((v) => v.id === e.target.value); if (next) onApply(next.filters as F) }}>
          <option value="">{t('web.views.choose')}</option>
          {rows.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select></Field>
      )}
      {value && <button type="button" className="tool-button" disabled={action.busy} onClick={() => void keep()}><BookmarkPlus className="size-4" aria-hidden="true" />{t('web.views.save')}</button>}
      {view && <button type="button" className="icon-button" aria-label={t('web.views.remove', { name: view.name })} title={t('web.views.remove', { name: view.name })} disabled={action.busy} onClick={() => void action.run(() => admin.deleteView(view.id))}><Trash2 className="size-4" aria-hidden="true" /></button>}
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
    </div>
  )
}
