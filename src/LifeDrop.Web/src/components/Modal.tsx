import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { t } from '../i18n.ts'

// The one pop-up window of the panel (plan step 5.144). The browser's own <dialog> keeps the focus inside, closes with Escape and gives the focus back.
// title: a heading bar with a close button. side: a sheet at the end edge of the screen instead of a box in the middle. form: a click beside the window does not close it, so typed data is not lost.
export function Modal({ label, onClose, className = '', wide = false, side = false, form = false, title, children }: {
  label: string; onClose: () => void; className?: string; wide?: boolean; side?: boolean; form?: boolean; title?: ReactNode; children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')   // jsdom has no showModal
  }, [])
  const size = side ? 'sheet' : `m-auto w-[calc(100vw-2rem)] ${wide ? 'max-w-4xl' : 'max-w-lg'}`
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`popover ${size} p-0 text-slate-900 backdrop:bg-black/50 ${className}`}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => !form && e.target === e.currentTarget && onClose()}
    >
      {title && (
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b bg-white px-5 py-3">
          <div className="min-w-0 flex-1 text-lg font-semibold">{title}</div>
          <button type="button" className="icon-button shrink-0" aria-label={t('web.dialog.close')} title={t('web.dialog.close')} onClick={onClose}><X className="size-5" aria-hidden="true" /></button>
        </div>
      )}
      {children}
    </dialog>
  )
}

/** A pop-up for one of the panel's forms: the window carries the heading, so the form's own frame and heading are not drawn a second time. */
export function FormModal({ title, wide = false, onClose, children }: { title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  return <Modal label={title} title={title} wide={wide} form onClose={onClose}><div className="form-body p-5">{children}</div></Modal>
}
