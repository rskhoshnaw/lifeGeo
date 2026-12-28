import { t } from '../i18n.ts'

export function CurrencySwitch({ value, onChange }: { value: string; onChange: (currency: string) => void }) {
  return (
    <div className="flex gap-1 rounded-full border bg-white p-1" role="group" aria-label={t('web.daily.currency')}>
      {['IQD', 'USD'].map((x) => <button key={x} type="button" className={`rounded-full px-3 py-0.5 text-xs ${value === x ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-600'}`} aria-pressed={value === x} onClick={() => onChange(x)}>{x}</button>)}
    </div>
  )
}
