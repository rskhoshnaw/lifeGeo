import { useEffect, useRef, type ReactNode } from 'react'

// The one pop-up window of the panel (plan step 5.144). The browser's own <dialog> keeps the focus inside, closes with Escape and gives the focus back.
export function Modal({ label, onClose, className = '', wide = false, children }: { label: string; onClose: () => void; className?: string; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')   // jsdom has no showModal
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`popover m-auto w-[calc(100vw-2rem)] ${wide ? 'max-w-4xl' : 'max-w-lg'} p-0 text-slate-900 backdrop:bg-black/50 ${className}`}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {children}
    </dialog>
  )
}
