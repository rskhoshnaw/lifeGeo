import { useRef, useState, type PointerEvent } from 'react'
import { t } from '../i18n.ts'

/** A box to sign in with a finger, a pen or the mouse (plan step 5.176). `onChange` gets the PNG as base64 without its heading, or null when it is empty. The ink is dark on white in every theme, because it is kept. */
export function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [signed, setSigned] = useState(false)
  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return [((e.clientX - box.left) / box.width) * e.currentTarget.width, ((e.clientY - box.top) / box.height) * e.currentTarget.height] as const
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    const pen = e.currentTarget.getContext('2d')
    if (!pen) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    if (!signed) { pen.fillStyle = '#fff'; pen.fillRect(0, 0, e.currentTarget.width, e.currentTarget.height) }
    Object.assign(pen, { strokeStyle: '#111827', lineWidth: 3, lineCap: 'round', lineJoin: 'round' })
    pen.beginPath()
    pen.moveTo(...at(e))
    drawing.current = true
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const pen = drawing.current ? e.currentTarget.getContext('2d') : null
    if (!pen) return
    pen.lineTo(...at(e))
    pen.stroke()
    setSigned(true)
  }
  function end(e: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return
    drawing.current = false
    if (signed) onChange(e.currentTarget.toDataURL('image/png').split(',')[1] ?? null)
  }
  function clear() {
    canvas.current?.getContext('2d')?.clearRect(0, 0, canvas.current.width, canvas.current.height)
    setSigned(false)
    onChange(null)
  }
  return (
    <div className="space-y-2">
      <canvas ref={canvas} width={600} height={220} role="img" aria-label={t('web.field.signHere')} className="h-40 w-full touch-none rounded-lg border bg-[#fff]" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
      <button type="button" className="tool-button" disabled={!signed} onClick={clear}>{t('web.field.clearSign')}</button>
    </div>
  )
}
