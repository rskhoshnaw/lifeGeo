// The markers of the maps (plan step 5.144): a round pin with two letters or a number, a coloured ring and a small name below it. Text only, never HTML from the server.
export type PinTone = 'live' | 'stale' | 'none' | 'start' | 'end' | 'stop' | 'good' | 'bad'

/** The part of an e-mail address before the @: short enough for a pin or a card. */
export const shortName = (email: string | null | undefined, fallback = '') => (email ?? fallback).split('@')[0]!

/** Two letters for a person: "karwan.mohammed@…" is KM, "rep7@…" is RE. */
export function initials(email: string | null | undefined, fallback = ''): string {
  const parts = shortName(email, fallback).split(/[._\-\s]+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0]![0]! + parts[1]![0]! : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

export function pin(text: string, tone: PinTone, label?: string): HTMLElement {
  const root = document.createElement('div')
  root.className = 'map-pin'
  root.dataset.tone = tone
  const dot = document.createElement('span')
  dot.className = 'map-pin-dot'
  dot.textContent = text
  root.append(dot)
  if (label) {
    const name = document.createElement('bdi')
    name.className = 'map-pin-name'
    name.textContent = label
    root.append(name)
  }
  return root
}
