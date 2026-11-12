/**
 * How the Developer page words a webhook and its deliveries (antwork.pen
 * "Webhooks" X8YT6 and the detail uqpwB). Pure, so the list, the detail page
 * and their tests read the same state the same way.
 */

export interface WebhookView {
  id: string
  url: string
  events: string[]
  description: string | null
  status: 'active' | 'disabled'
  disabledReason: string | null
  consecutiveFailures: number
  lastDeliveryAt: string | null
  lastStatus: number | null
  createdAt: string | null
}

export interface DeliveryView {
  id: string
  eventId: string
  type: string
  attempt: number
  ok: boolean
  final: boolean
  status: number | null
  latencyMs: number | null
  error: string | null
  createdAt: string | null
}

/** The event picker's groups; every type in `WEBHOOK_EVENT_TYPES` is in exactly one. */
export const WEBHOOK_EVENT_GROUPS = [
  ['posts', ['post.published', 'post.failed', 'post.scheduled']],
  ['accounts', ['account.needs_reconnect', 'account.disconnected']],
  ['autopilot', ['routine.due']],
] as const satisfies ReadonlyArray<readonly [string, readonly string[]]>

export type WebhookEventGroup = (typeof WEBHOOK_EVENT_GROUPS)[number][0]

export function eventGroupOf(type: string): WebhookEventGroup | null {
  for (const [group, types] of WEBHOOK_EVENT_GROUPS) {
    if ((types as readonly string[]).includes(type)) return group
  }
  return null
}

/** The message key of an event's plain sentence (`events.post_published`). */
export const eventMessageKey = (type: string) => `events.${type.replace('.', '_')}`

export const isOkStatus = (status: number | null) => status !== null && status >= 200 && status < 300

/**
 * - `paused`: switched off, by the user or by 20 failures in a row.
 * - `failing`: on, but the last event (or the last answer) was not a 2xx.
 * - `on`: on, and the last delivery got through.
 * - `idle`: on, nothing sent yet.
 */
export type WebhookHealth = 'paused' | 'failing' | 'on' | 'idle'

export function webhookHealth(w: Pick<WebhookView, 'status' | 'consecutiveFailures' | 'lastStatus' | 'lastDeliveryAt'>): WebhookHealth {
  if (w.status !== 'active') return 'paused'
  if (w.consecutiveFailures > 0) return 'failing'
  if (w.lastDeliveryAt && w.lastStatus !== null && !isOkStatus(w.lastStatus)) return 'failing'
  return w.lastDeliveryAt ? 'on' : 'idle'
}

/** The row's name: what the user called it, else the URL's host. */
export function webhookName(w: Pick<WebhookView, 'description' | 'url'>): string {
  return w.description?.trim() || hostOf(w.url)
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    // error-reporting: log-only — a stored URL always parses; the raw string is the fallback label.
    return url
  }
}

/** One attempt: delivered, will be retried, or the last try failed. */
export type DeliveryOutcome = 'ok' | 'retry' | 'fail'

export function deliveryOutcome(d: Pick<DeliveryView, 'ok' | 'final'>): DeliveryOutcome {
  if (d.ok) return 'ok'
  return d.final ? 'fail' : 'retry'
}

/** "Today 13:42", "Yest. 19:02", or "Nov 10 08:14", in the reader's clock. */
export function deliveryWhen(iso: string, now: Date, locale: string): { day: 'today' | 'yesterday' | 'date'; time: string; date: string } {
  const at = new Date(iso)
  const time = at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
  const date = at.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const t = at.getTime()
  if (t >= startOfToday) return { day: 'today', time, date }
  if (t >= startOfToday - 86_400_000) return { day: 'yesterday', time, date }
  return { day: 'date', time, date }
}

/** Minutes / hours ago for the last-used and last-delivery columns, else null for "use the date". */
export function agoParts(iso: string, now: Date): { unit: 'now' | 'minutes' | 'hours'; n: number } | null {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000)
  if (minutes < 1) return { unit: 'now', n: 0 }
  if (minutes < 60) return { unit: 'minutes', n: minutes }
  if (minutes < 60 * 24) return { unit: 'hours', n: Math.floor(minutes / 60) }
  return null
}
