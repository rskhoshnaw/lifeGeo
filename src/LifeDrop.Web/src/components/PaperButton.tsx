import { createContext, useCallback, useContext, useState } from 'react'
import { Printer } from 'lucide-react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import type { DocSheet } from './documentData.ts'
import { PrintDialog } from './DocumentSheet.tsx'

/** The code of the company one works in; its name stands on every paper. */
export const CompanyCode = createContext('')

/** Opens the paper of a record: look first, then print or save as PDF (step 5.167). */
export function PaperButton({ admin, sheet, number }: { admin: AdminApi; sheet: () => DocSheet; number?: string }) {
  const [paper, setPaper] = useState<DocSheet | null>(null)
  return (
    <>
      <button type="button" className="tool-button" aria-label={number && `${t('web.stat.print')} ${number}`} onClick={() => setPaper(sheet())}><Printer className="size-4" aria-hidden="true" />{!number && t('web.stat.print')}</button>
      {paper && <OpenPaper admin={admin} paper={paper} onClose={() => setPaper(null)} />}
    </>
  )
}

function OpenPaper({ admin, paper, onClose }: { admin: AdminApi; paper: DocSheet; onClose: () => void }) {
  const company = useContext(CompanyCode)
  return <PrintDialog title={paper.title} admin={admin} company={company} load={useCallback(() => Promise.resolve([paper]), [paper])} onClose={onClose} />
}
