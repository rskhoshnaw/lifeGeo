import { t } from '../i18n.ts'

// Access of the company is stopped (plan step 5.121). The sign-in is kept, so "try again" continues where the user was.
export function SuspendedPage({ onRetry, onSignOut }: { onRetry: () => void; onSignOut: () => void }) {
  return (
    <main className="mx-auto max-w-md space-y-4 p-8 text-center">
      <h1 className="text-xl font-semibold">{t('web.suspended.title')}</h1>
      <p role="alert">{t('web.login.error.suspended')}</p>
      <div className="flex justify-center gap-2">
        <button className="rounded bg-brand-700 px-3 py-1 text-white" onClick={onRetry}>
          {t('web.suspended.retry')}
        </button>
        <button className="rounded border px-3 py-1" onClick={onSignOut}>
          {t('web.suspended.signOut')}
        </button>
      </div>
    </main>
  )
}
