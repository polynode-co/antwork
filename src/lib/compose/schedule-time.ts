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

export type RescheduleCheck =
  | { ok: true; at: Date }
  | { ok: false; reason: 'incomplete' | 'past' }

/**
 * What a changed date or time on a saved post means. The picker reports every
 * change, so it can hand over a day with no time yet (or the reverse): that is
 * `incomplete`, an answer the caller shows, never an Invalid Date. Built by
 * hand, `NaN <= now` is false, the past check let it through and
 * `toISOString()` threw "Invalid time value" (#3196).
 */
export function checkReschedule(date?: string, time?: string, now: number = Date.now()): RescheduleCheck {
  const at = scheduleInstant(date, time)
  if (!at) return { ok: false, reason: 'incomplete' }
  if (at.getTime() <= now) return { ok: false, reason: 'past' }
  return { ok: true, at }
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
