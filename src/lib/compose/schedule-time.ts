/**
 * The compose page keeps its schedule as two strings, the values of a date and
 * a time input ("2026-11-18", "09:30"), both in the viewer's own timezone.
 */

/**
 * A date as a date input holds it: the viewer's calendar day, not UTC's.
 *
 * `toISOString().split('T')[0]` is UTC's day. Paired with local hours it moved
 * a post loaded into the composer by a day whenever the two calendars
 * disagreed: 02:00 on the 19th in Karachi came back as 02:00 on the 18th,
 * already past, and scheduling it was refused (#3000).
 */
export function toDateInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The instant a chosen date and time mean, or null when either is missing or unreadable. */
export function scheduleInstant(date?: string, time?: string): Date | null {
  if (!date || !time) return null
  const at = new Date(`${date}T${time}:00`)
  return Number.isNaN(at.getTime()) ? null : at
}

/**
 * True when the chosen time has already gone. The server refuses those
 * (`scheduled_for_in_past`), so the composer says so before sending: a refusal is usually
 * someone pressing Schedule again (#3000).
 */
export function isPastSchedule(date?: string, time?: string, now: number = Date.now()): boolean {
  const at = scheduleInstant(date, time)
  return at !== null && at.getTime() <= now
}

/**
 * `?date=` on the compose page: the day picked on the Calendar ("+ post" on an
 * empty day). The person chose it, so it is not a guess: the composer opens on
 * Schedule with that date and the time left for them to pick (#3693).
 */
export const COMPOSE_DAY_PARAM = 'date'

/**
 * The day a compose link asks for (`YYYY-MM-DD`), or null. Ignored when the
 * link opens a saved post (`postId`: the post's own time wins), when it is not
 * a real calendar day, and when it has already gone: a day in the past cannot
 * be scheduled, so it would only arm the composer with a refusal.
 */
export function composeDayFromSearch(search: string, now: Date = new Date()): string | null {
  const params = new URLSearchParams(search)
  if (params.get('postId')) return null
  const value = params.get(COMPOSE_DAY_PARAM)
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  if (toDateInputValue(new Date(year, month - 1, day)) !== value) return null
  return value < toDateInputValue(now) ? null : value
}

/**
 * The URL without `date`, or null when it has none. Dropped once the person
 * picks a date or mode themselves, so a reload keeps their pick instead of the
 * Calendar's day.
 */
export function withoutComposeDay(href: string): string | null {
  const url = new URL(href)
  if (!url.searchParams.has(COMPOSE_DAY_PARAM)) return null
  url.searchParams.delete(COMPOSE_DAY_PARAM)
  return url.toString()
}

/**
 * The day to pair with a picked time. A time earlier than now on the chosen
 * day (a suggested 09:30 picked at four in the afternoon, with today selected)
 * means the next day, never a time that has passed.
 */
export function dateForPickedTime(date: string | undefined, time: string, now: Date = new Date()): string {
  const tomorrow = toDateInputValue(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  if (!date) return tomorrow
  return date === toDateInputValue(now) && isPastSchedule(date, time, now.getTime()) ? tomorrow : date
}
