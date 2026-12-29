import { useState } from 'react'
import type { AdminApi, CustomerImportRow, DoctorImportRow, ProductImportRow } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { customersFromCsv, customersTemplateCsv, doctorsFromCsv, doctorsTemplateCsv, productsFromCsv, productsTemplateCsv } from './csv.ts'
import { FileImport, type ImportKind } from './FileImport.tsx'

// A list of doctors (step 5.9) or of customers of every type (step 5.172).
export function DoctorImport({ admin, onImported }: { admin: AdminApi; onImported: () => void }) {
  const [doctors, setDoctors] = useState(true)
  const doctorList: ImportKind<DoctorImportRow> = { text: 'web.doctorImport', file: 'doctors-template.csv', template: doctorsTemplateCsv, parse: doctorsFromCsv, send: admin.importDoctors }
  const customerList: ImportKind<CustomerImportRow> = { text: 'web.customerImport', file: 'customers-template.csv', template: customersTemplateCsv, parse: customersFromCsv, send: admin.importCustomers }
  return (
    <div className="space-y-4">
      <div className="segments" role="group" aria-label={t('web.customerImport.which')}>
        <button type="button" aria-pressed={doctors} onClick={() => setDoctors(true)}>{t('web.customerImport.doctors')}</button>
        <button type="button" aria-pressed={!doctors} onClick={() => setDoctors(false)}>{t('web.customerImport.all')}</button>
      </div>
      {doctors ? <FileImport key="doctors" kind={doctorList} onImported={onImported} /> : <FileImport key="all" kind={customerList} onImported={onImported} />}
    </div>
  )
}

export function ProductImport({ admin, onImported }: { admin: AdminApi; onImported: () => void }) {
  const list: ImportKind<ProductImportRow> = {
    text: 'web.productImport', file: 'products-template.csv', template: productsTemplateCsv, parse: productsFromCsv,
    send: async (rows, dryRun) => { const r = await admin.importProducts(rows, dryRun); return { created: r.created, duplicates: r.existing, errors: r.errors } },
  }
  return <FileImport kind={list} onImported={onImported} />
}
