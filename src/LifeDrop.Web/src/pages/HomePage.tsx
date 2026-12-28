import { can, Permissions, type AdminApi, type Me } from '../api/admin.ts'
import type { Account } from '../api/client.ts'
import { ApprovalQueue } from '../components/ApprovalQueue.tsx'
import { iconFor, planned } from '../components/nav.ts'
import { PlannedTag } from '../components/Planned.tsx'
import { t } from '../i18n.ts'
import { DashboardPage } from './DashboardPage.tsx'

// Landing page after sign-in. A reader of the reports gets the dashboard; everybody else what waits for them and a door to every screen of their role.
export function HomePage({ account, admin, me, shortcuts, onOpen }: { account: Account; admin: AdminApi; me: Me | null; shortcuts: { id: string; label: string }[]; onOpen: (id: string) => void }) {
  const pages = shortcuts.map((s) => s.id)
  if (me && can(me, ...Permissions.reports)) return <DashboardPage admin={admin} me={me} pages={pages} onOpen={onOpen} />
  return (
    <section className="mx-auto max-w-5xl space-y-8 p-6 lg:p-10">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">{t('web.home.welcome')}</h2>
        <p className="mt-1 text-slate-600">{t('web.home.signedInAs', { email: account.email, tenant: account.tenantCode })}</p>
      </div>
      {me && <ApprovalQueue admin={admin} me={me} pages={pages} version={0} onOpen={onOpen} />}
      {shortcuts.length > 0 && (
        <div>
          <h3 className="eyebrow mb-3">{t('web.home.shortcuts')}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shortcuts.map((s) => {
              const Icon = iconFor(s.id)
              return (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="panel flex w-full items-center gap-3 px-4 py-3.5 text-start text-slate-900 no-underline transition-colors hover:border-brand-300 hover:bg-brand-50/60"
                    onClick={(e) => {
                      e.preventDefault()
                      onOpen(s.id)
                    }}
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-md bg-brand-50 text-brand-700">
                      <Icon className="size-[1.15rem]" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="font-medium">{s.label}</span>
                    {planned.has(s.id) && <PlannedTag />}
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}
