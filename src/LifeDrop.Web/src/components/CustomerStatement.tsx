import { useCallback } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t, type TextKey } from '../i18n.ts'
import { downloadText } from './download.ts'
import { statementCsv } from './statementCsv.ts'
import { useLoad } from './useLoad.ts'

// The statement of a customer (step 5.133): every ledger line in order, with the balance of its currency after each line.
const money = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 3 })
const day = (at: string) => new Date(at).toLocaleString('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'short', timeStyle: 'short' })

export function CustomerStatement({ admin, customerId }: { admin: AdminApi; customerId: string }) {
  const statement = useLoad(useCallback(() => admin.customerStatement(customerId), [admin, customerId]))
  const lines = statement.data?.lines ?? []
  if (lines.length === 0) return null
  const exportCsv = () => downloadText(`statement-${customerId}.csv`, statementCsv(lines, (kind) => t(`web.statement.kind.${kind}` as TextKey)), 'text/csv;charset=utf-8')
  return (
    <div className="mt-4 overflow-x-auto">
      <div className="flex items-center gap-3">
        <h4 className="font-medium">{t('web.statement.title')}</h4>
        <button type="button" className="text-sm underline" onClick={exportCsv}>CSV</button>
      </div>
      <div className="table-scroll"><table className="w-full text-start text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-1">{t('web.payments.date')}</th>
            <th>{t('web.payments.currency')}</th>
            <th>{t('web.payments.note')}</th>
            <th>{t('web.payments.amount')}</th>
            <th>{t('web.statement.balance')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={`${line.at}-${i}`} className="border-b">
              <td className="py-1">{day(line.at)}</td>
              <td>{line.currency}</td>
              <td>{t(`web.statement.kind.${line.kind}` as TextKey)}{line.note ? ` · ${line.note}` : ''}</td>
              <td>{money(line.amount)}</td>
              <td className="font-semibold">{money(line.running)}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  )
}
