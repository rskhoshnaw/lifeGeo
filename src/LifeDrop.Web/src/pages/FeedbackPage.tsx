import { iraqTime } from '../components/when.ts'
import { Field } from '../components/Field.tsx'
import { useCallback, useEffect, useState } from 'react'
import { AdminApi, errorMessage, type Feedback, type FeedbackFilters, type FeedbackStatus, type UserSummary } from '../api/admin.ts'
import { Badge, type Tone } from '../components/Badge.tsx'
import { FormModal } from '../components/Modal.tsx'
import { Facts, PageHead } from '../components/PageHead.tsx'
import { TabPanel, Tabs } from '../components/Tabs.tsx'
import { useAction, useLoad } from '../components/useLoad.ts'
import { t, type TextKey } from '../i18n.ts'

const statuses: FeedbackStatus[] = ['new', 'in_review', 'done']
const kinds = ['suggestion', 'complaint', 'note'] as const
const tone: Record<FeedbackStatus, Tone> = { new: 'warn', in_review: 'info', done: 'good' }
const when = iraqTime()

// Feedback from the field (plan step 5.30): what the users sent from the app (a suggestion, a complaint or a note, about the work or about a customer, with photos). A manager
// reads the list (the whole company, or the own region), opens one, answers it (the author is told and sees the answer in the app) and sets its status.
export function FeedbackPage({ admin }: { admin: AdminApi }) {
  const [filters, setFilters] = useState<FeedbackFilters>({})
  const users = useLoad(useCallback(() => admin.users().catch(() => [] as UserSummary[]), [admin]))
  const first = useLoad(useCallback(() => admin.feedbackList(filters), [admin, filters]))
  const [more, setMore] = useState<Feedback[]>([])
  const [done, setDone] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Said on the page, not in the window: the window closes when the new status takes the item out of the chosen tab.
  const [saved, setSaved] = useState(false)
  const items = [...(first.data ?? []), ...more]
  const open = items.find((x) => x.id === openId) ?? null

  const change = (next: FeedbackFilters) => {
    setFilters(next)
    setMore([])
    setDone(false)
  }

  async function loadMore() {
    try {
      const page = await admin.feedbackList(filters, items[items.length - 1]?.createdAt)
      setMore([...more, ...page])
      if (page.length < 50) setDone(true)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  function refresh() {
    setMore([])
    setDone(false)
    first.reload()
  }

  return (
    <section className="space-y-5 p-4 text-sm lg:p-6">
      <PageHead title={t('web.feedback.title')} />
      <Tabs name="feedback" label={t('web.feedback.statusLabel')} value={filters.status || 'all'} onChange={(id) => change({ ...filters, status: id === 'all' ? '' : (id as FeedbackStatus) })} items={[
        { id: 'all', label: t('web.feedback.allStatuses') },
        ...statuses.map((s) => ({ id: s, label: t(`web.feedback.status.${s}` as TextKey) })),
      ]} />
      <div className="toolbar">
        <Field><select aria-label={t('web.feedback.kindLabel')} value={filters.kind ?? ''} onChange={(e) => change({ ...filters, kind: e.target.value as (typeof kinds)[number] | '' })}>
          <option value="">{t('web.feedback.allKinds')}</option>
          {kinds.map((k) => <option key={k} value={k}>{t(`web.feedback.kind.${k}` as TextKey)}</option>)}
        </select></Field>
        {(users.data ?? []).length > 0 && (
          <Field><select aria-label={t('web.feedback.author')} value={filters.userId ?? ''} onChange={(e) => change({ ...filters, userId: e.target.value })}>
            <option value="">{t('web.feedback.allUsers')}</option>
            {(users.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.email ?? u.id}</option>)}
          </select></Field>
        )}
      </div>
      {saved && <p role="status" className="tile text-green-800">{t('web.c360.saved')}</p>}
      {(error ?? first.error) && <p role="alert" className="text-red-700">{error ?? first.error}</p>}
      <TabPanel name="feedback" id={filters.status || 'all'} active className="space-y-4">
        {first.data && items.length === 0 && <p className="panel p-6 text-slate-600">{t('web.feedback.none')}</p>}
        {items.length > 0 && (
          <div className="table-scroll"><table className="w-full text-start">
            <thead>
              <tr>
                <th>{t('web.feedback.text')}</th>
                <th>{t('web.feedback.kindLabel')}</th>
                <th>{t('web.feedback.statusLabel')}</th>
                <th>{t('web.feedback.author')}</th>
                <th>{t('web.feedback.customer')}</th>
                <th>{t('web.feedback.date')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((f) => (
                <tr key={f.id}>
                  <td><span className="line-clamp-2 min-w-56 max-w-md"><bdi>{f.body}</bdi></span></td>
                  <td>{t(`web.feedback.kind.${f.kind}` as TextKey)}</td>
                  <td><Badge tone={tone[f.status]}>{t(`web.feedback.status.${f.status}` as TextKey)}</Badge></td>
                  <td>{f.userEmail ?? f.userId}</td>
                  <td>{f.customerCode ? `${f.customerCode} · ${f.customerName ?? ''}` : '—'}</td>
                  <td className="whitespace-nowrap">{when.format(new Date(f.createdAt))}</td>
                  <td className="text-end">
                    <button className="rounded border px-3 py-1" aria-label={`${t('web.feedback.open')} ${f.userEmail ?? ''}`} onClick={() => { setSaved(false); setOpenId(f.id) }}>
                      {t('web.feedback.open')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        {first.data && first.data.length === 50 && !done && (
          <button className="rounded border px-3 py-1" onClick={() => void loadMore()}>
            {t('web.action.loadMore')}
          </button>
        )}
      </TabPanel>
      {open && (
        <FormModal title={`${t(`web.feedback.kind.${open.kind}` as TextKey)} · ${open.userEmail ?? open.userId}`} wide onClose={() => setOpenId(null)}>
          <FeedbackDetail key={open.id} admin={admin} item={open} onChanged={() => { setSaved(true); refresh() }} />
        </FormModal>
      )}
    </section>
  )
}

// One feedback with its photos, the answers so far, a box for a new answer and the status buttons.
function FeedbackDetail({ admin, item, onChanged }: { admin: AdminApi; item: Feedback; onChanged: () => void }) {
  const [reply, setReply] = useState('')
  const [photos, setPhotos] = useState<string[]>([])
  const action = useAction(onChanged)

  const photoKey = item.photoIds.join(',')
  useEffect(() => {
    let active = true
    const urls: string[] = []
    const ids = photoKey ? photoKey.split(',') : []
    void Promise.all(ids.map((photoId) => admin.feedbackPhotoUrl(item.id, photoId).catch(() => null))).then((loaded) => {
      const ok = loaded.filter((u): u is string => u !== null)
      urls.push(...ok)
      if (active) setPhotos(ok)
      else ok.forEach((u) => URL.revokeObjectURL(u))
    })
    return () => {
      active = false
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [admin, item.id, photoKey])

  async function send() {
    const text = reply.trim()
    if (!text) return
    await action.run(async () => {
      await admin.replyFeedback(item.id, text)
      setReply('')   // only an answer that was saved is cleared
    })
  }

  return (
    <div className="space-y-5 text-sm">
      {action.error && <p role="alert" className="text-red-700">{action.error}</p>}
      <Facts items={[
        [t('web.feedback.date'), when.format(new Date(item.createdAt))],
        [t('web.feedback.customer'), item.customerCode && `${item.customerCode} · ${item.customerName ?? ''}`],
        [t('web.feedback.statusLabel'), (
          <span className="mt-1 flex flex-wrap gap-2" role="group" aria-label={t('web.feedback.statusLabel')}>
            {statuses.map((s) => (
              <button key={s} className={`rounded border px-3 py-1 ${item.status === s ? 'border-brand-700 bg-brand-50 font-semibold text-brand-800 disabled:opacity-100' : ''}`} aria-pressed={item.status === s} disabled={action.busy || item.status === s} onClick={() => void action.run(() => admin.setFeedbackStatus(item.id, s))}>
                {t(`web.feedback.status.${s}` as TextKey)}
              </button>
            ))}
          </span>
        )],
      ]} />
      <p className="tile whitespace-pre-wrap text-base" dir="auto">{item.body}</p>
      {photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {photos.map((url, i) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              <img src={url} alt={t('web.feedback.photoAlt', { number: i + 1 })} className="h-28 rounded border object-cover" />
            </a>
          ))}
        </div>
      )}
      <div className="space-y-2">
        <h4 className="font-semibold">{t('web.feedback.replies')}</h4>
        {item.replies.length === 0 && <p className="text-slate-600">{t('web.feedback.noReplies')}</p>}
        <ul className="space-y-2">
          {item.replies.map((r) => (
            <li key={r.id} className="rounded-lg border-s-4 border-s-brand-500 bg-slate-50 p-3">
              <div className="text-xs text-slate-600"><bdi>{r.userEmail ?? r.userId}</bdi> · {when.format(new Date(r.createdAt))}</div>
              <div className="whitespace-pre-wrap" dir="auto">{r.body}</div>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-3">
        <Field wide><textarea aria-label={t('web.feedback.replyPlaceholder')} className="min-h-24" maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} /></Field>
        <button className="justify-self-end bg-brand-700 px-4 py-2 text-white" disabled={action.busy || !reply.trim()} onClick={() => void send()}>{t('web.feedback.send')}</button>
      </div>
    </div>
  )
}
