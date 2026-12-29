import { zonedParts, zonedTimeToUtc } from '@/lib/posts/posting-settings'

const two = (n: number) => String(n).padStart(2, '0')

/** An instant as `YYYY-MM-DDTHH:MM` on the zone's own clock, for a datetime-local input. */
export function toZonedInput(iso: string | null, timeZone: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return ''
  const p = zonedParts(Date.parse(iso), timeZone)
  return `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}`
}

/** The instant a zone's clock shows this wall time, or null for an empty or half-typed value. */
export function fromZonedInput(value: string, timeZone: string): string | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (!m) return null
  const [year, month, day, hour, minute] = m.slice(1).map(Number)
  if (year < 2000) return null
  return new Date(zonedTimeToUtc(year, month, day, hour, minute, timeZone)).toISOString()
}

/** "Thu 14 Jan, 17:00" in the zone. */
export function formatZonedTime(iso: string, timeZone: string, locale: string): string {
  const at = new Date(iso)
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-GB', { timeZone, ...options }).format(at)
  const day = part({ weekday: 'short', day: 'numeric', month: 'short' }).replace(/,/g, '')
  return `${day}, ${part({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`
}

/** "Madrid" from "Europe/Madrid". */
export function zoneCity(timeZone: string): string {
  return (timeZone.split('/').pop() ?? timeZone).replace(/_/g, ' ')
}
