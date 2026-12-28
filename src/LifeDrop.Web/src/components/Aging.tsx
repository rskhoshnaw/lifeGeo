import { t } from '../i18n.ts'
import { word } from './figures.ts'
import { Block } from './Planned.tsx'

/** Debts by age: the frame of the design; the server does not count the age of a debt. */
export function Aging() {
  return (
    <Block title={t('web.accounting.aging')} hint={t('web.accounting.agingHint')} end={<span className="font-semibold">{t('web.reports.noValue')}</span>}>
      <div className="mb-4 h-3 rounded-full bg-slate-100" aria-hidden="true" />
      <dl className="space-y-2">
        {['days30', 'days60', 'days90'].map((d) => <div key={d} className="tile flex items-center justify-between"><dt className="font-medium">{word(d)}</dt><dd>{t('web.reports.noValue')}</dd></div>)}
      </dl>
      <p className="mt-4 text-sm text-slate-600">{t('web.planned.empty')}</p>
    </Block>
  )
}
