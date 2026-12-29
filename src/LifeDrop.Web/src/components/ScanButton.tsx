import { useEffect, useRef, useState } from 'react'
import { ScanBarcode } from 'lucide-react'
import { t } from '../i18n.ts'
import { Modal } from './Modal.tsx'

interface Detector { detect: (from: HTMLVideoElement) => Promise<{ rawValue: string }[]> }
const detectorOf = () => (window as unknown as { BarcodeDetector?: new () => Detector }).BarcodeDetector

/** Reads a barcode with the camera (plan step 5.176). Only a browser that can do it shows the button; a scanner on USB types into the search box beside it. */
export function ScanButton({ onCode }: { onCode: (code: string) => void }) {
  const [open, setOpen] = useState(false)
  if (!detectorOf() || !navigator.mediaDevices?.getUserMedia) return null
  return (
    <>
      <button type="button" className="tool-button" onClick={() => setOpen(true)}><ScanBarcode className="size-4" aria-hidden="true" />{t('web.scan.open')}</button>
      {open && <Scanner onClose={() => setOpen(false)} onCode={(code) => { setOpen(false); onCode(code) }} />}
    </>
  )
}

function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const found = useRef(onCode)
  const [problem, setProblem] = useState(false)
  useEffect(() => { found.current = onCode })
  useEffect(() => {
    let active = true
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout>
    const detector = new (detectorOf()!)()
    const look = async () => {
      if (!active || !video.current) return
      const codes = video.current.readyState >= 2 ? await detector.detect(video.current).catch(() => []) : []
      if (!active) return
      if (codes[0]?.rawValue) found.current(codes[0].rawValue)
      else timer = setTimeout(() => void look(), 200)
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(
      async (given) => {
        stream = given
        if (!active) return given.getTracks().forEach((track) => track.stop())
        video.current!.srcObject = given
        await video.current!.play().catch(() => undefined)
        void look()
      },
      () => active && setProblem(true),
    )
    return () => { active = false; clearTimeout(timer); stream?.getTracks().forEach((track) => track.stop()) }
  }, [])
  return (
    <Modal label={t('web.scan.open')} title={t('web.scan.open')} onClose={onClose}>
      <div className="space-y-3 p-5 text-sm">
        {problem ? <p role="alert" className="text-red-700">{t('web.scan.noCamera')}</p> : <><video ref={video} muted playsInline className="w-full rounded-lg bg-black" /><p className="text-slate-600">{t('web.scan.hint')}</p></>}
      </div>
    </Modal>
  )
}
