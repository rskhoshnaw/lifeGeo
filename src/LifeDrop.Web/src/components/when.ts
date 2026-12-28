/** Day and time in Iraq, kept in one piece: without the isolate the comma of "22/12/2026, 11:00" jumps to the other side in a right-to-left table. */
export const iraqTime = (timeStyle: 'short' | 'medium' = 'short') => {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Baghdad', dateStyle: 'short', timeStyle })
  return { format: (at: Date) => `\u2066${format.format(at)}\u2069` }
}

/** The day in Iraq as 2026-12-28. */
export const iraqDay = (at: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date(at))
