/** Day and time in Iraq, kept in one piece: without the isolate the comma of "22/12/2026, 11:00" jumps to the other side in a right-to-left table. */
export const iraqTime = (timeStyle: 'short' | 'medium' = 'short') => {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'short', timeStyle })
  return { format: (at: Date) => `\u2066${format.format(at)}\u2069` }
}

/** A date or number that keeps its own order inside a right-to-left sentence (Unicode isolates). */
export const isolate = (text: string) => `\u2066${text}\u2069`
