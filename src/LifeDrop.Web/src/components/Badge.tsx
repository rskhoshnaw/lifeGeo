import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info'

const tones: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  good: 'bg-green-100 text-green-800',
  warn: 'bg-amber-100 text-amber-800',
  bad: 'bg-red-100 text-red-700',
  info: 'bg-blue-100 text-blue-700',
}

/** A quiet status label: soft tint, a small dot (an alert sign for bad news), no outline. The text always carries the meaning; colour only helps scanning. */
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>
      {tone === 'bad' ? <CircleAlert className="size-3.5" aria-hidden="true" /> : <span aria-hidden className="size-1.5 rounded-full bg-current opacity-70" />}
      {children}
    </span>
  )
}
