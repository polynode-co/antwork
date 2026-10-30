/**
 * The email switches on Settings → Notifications, shared by the route
 * and the modal. Client-safe: no env, no server imports.
 *
 * Every switch defaults to ON, and none of them is stored by us:
 *
 * - `marketing` is PostHog's own opt-out list for "all marketing" (no
 *   category), the same list the `{{ unsubscribe_url }}` page writes. Turning
 *   it off here and clicking unsubscribe in an email are one action.
 * - `publish_failed` / `connection_expiring` / `approval_decided` are PostHog
 *   person properties. The service workflows exclude `== false`, so an absent
 *   property is on. `approval_decided` is the author's "approved" / "changes
 *   requested" email (`emails/lifecycle/approval-decided.ts`, Agency).
 */
export const NOTIFICATION_SETTINGS = ['marketing', 'publish_failed', 'connection_expiring', 'approval_decided'] as const

export type NotificationSetting = (typeof NOTIFICATION_SETTINGS)[number]

export type NotificationPreferences = Record<NotificationSetting, boolean>

/** Person properties the service workflows filter on. */
export const NOTIFICATION_PERSON_PROPERTY = {
  publish_failed: 'notify_publish_failed',
  connection_expiring: 'notify_connection_expiring',
  approval_decided: 'notify_approval_decided',
} as const satisfies Partial<Record<NotificationSetting, string>>

/** Error codes the route returns. The modal maps them to a note. */
export const NOTIFICATION_ERROR = {
  /** No PostHog API key in this environment (dev, local). */
  UNCONFIGURED: 'notifications_unconfigured',
  /** PostHog's API failed or timed out. */
  UPSTREAM: 'notifications_upstream_failed',
  /** The signed-in account has no email to opt in or out. */
  NO_EMAIL: 'notifications_no_email',
  INVALID: 'notifications_invalid_request',
} as const

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  marketing: true,
  publish_failed: true,
  connection_expiring: true,
  approval_decided: true,
}

export function isNotificationSetting(value: unknown): value is NotificationSetting {
  return typeof value === 'string' && (NOTIFICATION_SETTINGS as readonly string[]).includes(value)
}

/**
 * What the panel renders, from the GET response.
 *
 * Anything but a well-formed 200 shows every switch ON and disabled: on is the
 * truthful default (nothing has been turned off that we know of), and disabled
 * keeps a click from pretending to save. `note` says which of the two reasons.
 */
export type NotificationPanelState =
  | { status: 'ready'; values: NotificationPreferences }
  | { status: 'unavailable'; values: NotificationPreferences; note: 'unconfigured' | 'error' }

export function notificationPanelState(httpStatus: number, body: unknown): NotificationPanelState {
  const fallback = { ...DEFAULT_NOTIFICATION_PREFERENCES }
  if (httpStatus === 503) {
    return { status: 'unavailable', values: fallback, note: 'unconfigured' }
  }
  const prefs = (body as { preferences?: unknown } | null)?.preferences
  if (httpStatus !== 200 || !prefs || typeof prefs !== 'object') {
    return { status: 'unavailable', values: fallback, note: 'error' }
  }
  const values = { ...fallback }
  for (const key of NOTIFICATION_SETTINGS) {
    const v = (prefs as Record<string, unknown>)[key]
    // Only an explicit false is off, matching the workflow filters.
    values[key] = v !== false
  }
  return { status: 'ready', values }
}
