import { useCallback, useEffect } from 'react'
import type { AdminApi } from '../api/admin.ts'
import { t } from '../i18n.ts'
import { useLoad } from './useLoad.ts'

/** The signature of whoever took the goods, when one was taken (plan step 5.176). It is ink on white paper in every theme. */
export function SignatureView({ admin, orderId }: { admin: AdminApi; orderId: string }) {
  const image = useLoad(useCallback(() => admin.signature(orderId).catch(() => null), [admin, orderId])).data
  useEffect(() => () => { if (image) URL.revokeObjectURL(image) }, [image])
  return image ? <figure className="space-y-1"><figcaption className="font-semibold">{t('web.field.signature')}</figcaption><img src={image} alt={t('web.field.signature')} className="h-32 max-w-full rounded-lg border bg-[#fff]" /></figure> : null
}
