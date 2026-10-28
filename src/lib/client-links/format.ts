/**
 * Dates on the client-link pages, in the workspace's time zone, so the
 * client reads the same time the team scheduled. Pure, for the server pages
 * and the review view alike.
 */

/** The zone when the runtime knows it; an unknown one would throw. */
function zone(timeZone: string | null): string | undefined {
  if (!timeZone) return undefined
  try {
    new Intl.DateTimeFormat('en', { timeZone })
    return timeZone
  } catch {
    // error-reporting: log-only — an unknown zone falls back to the runtime's
    return undefined
  }
}

/** "Fri, Nov 20 · 11:00": a client reads it weeks ahead, so the month is in it. */
export function formatClientDate(iso: string, locale: string, timeZone: string | null): string {
  const date = new Date(iso)
  const tz = zone(timeZone)
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz }).format(date)
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(date)
  return `${day} · ${time}`
}

/** "January 24", for "works until" and "you approved it on". */
export function formatClientDay(iso: string, locale: string, timeZone: string | null): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: zone(timeZone) }).format(new Date(iso))
}
