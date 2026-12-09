import {
  NOTIFICATION_PERSON_PROPERTY,
  type NotificationPreferences,
} from '@/lib/notification-settings'

/**
 * Server-only reads and writes against PostHog's private API for the
 * notification switches.
 *
 * Uses a personal API key (`POSTHOG_MESSAGING_API_KEY`) with `hog_flow:read`, `hog_flow:write` and `query:read`.
 * Not the `phc_` project key: that one can only ingest.
 *
 * Endpoints (PostHog OpenAPI, `/api/schema/`):
 * - `GET  /api/projects/:id/messaging_preferences/opt_outs/?search=` lists
 *   recipients opted out of all marketing when `category_key` is omitted;
 *   `search` is a case-insensitive substring match on the identifier.
 * - `POST .../messaging_preferences/add_opt_out/`    `{ identifier }`
 * - `POST .../messaging_preferences/remove_opt_out/` `{ identifier }`
 * - `POST /api/projects/:id/query/` HogQL for person properties. Not the
 *   persons endpoint: that needs `person:read`, which the key does not have.
 *
 * Every failure becomes {@link PostHogApiError}. Callers treat it as the log
 * tier: PostHog being slow or down is not a line of our code to change. The
 * log line tells a credential problem ({@link PostHogApiError.isKeyRejected})
 * apart from a transient one, because only the first needs a new key.
 */

const TIMEOUT_MS = 5_000

export class PostHogApiError extends Error {
  readonly isPostHogApiError = true
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'PostHogApiError'
  }

  /** PostHog refused the key itself (401/403): invalid, expired or missing a scope. */
  get isKeyRejected(): boolean {
    return this.status === 401 || this.status === 403
  }
}

/** Branded check, not `instanceof` — see the cross-chunk hazard in memory. */
export function isPostHogApiError(error: unknown): error is PostHogApiError {
  return Boolean((error as { isPostHogApiError?: boolean } | null)?.isPostHogApiError)
}

interface MessagingConfig {
  key: string
  base: string
}

/** Null when the key or the project id is absent, which is every environment but prd. */
export function getMessagingConfig(): MessagingConfig | null {
  const key = process.env.POSTHOG_MESSAGING_API_KEY
  if (!key) return null
  const host = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
  const project = process.env.POSTHOG_PROJECT_ID
  if (!project) return null
  return { key, base: `${host}/api/projects/${project}` }
}

async function call(
  config: MessagingConfig,
  path: string,
  init: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<unknown> {
  // The log line names the endpoint, never the query string: `search=` is an email.
  const endpoint = path.split('?')[0]
  let res: Response
  try {
    res = await fetch(`${config.base}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${config.key}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (error) {
    throw new PostHogApiError(`${endpoint} request failed: ${(error as Error)?.message ?? 'unknown'}`)
  }
  if (!res.ok) {
    throw new PostHogApiError(`${endpoint} HTTP ${res.status}`, res.status)
  }
  return res.json().catch(() => {
    // error-reporting: log-only — callers validate the shape and turn a null
    // into PostHogApiError; writes ignore the body entirely.
    return null
  })
}

/** True when `email` is on the all-marketing opt-out list. */
export async function isOptedOutOfMarketing(config: MessagingConfig, email: string): Promise<boolean> {
  const params = new URLSearchParams({ search: email, page_size: '100' })
  const body = (await call(config, `/messaging_preferences/opt_outs/?${params}`)) as {
    results?: Array<{ identifier?: string; preferences?: Record<string, string> }>
  } | null
  if (!body || !Array.isArray(body.results)) {
    throw new PostHogApiError('unexpected opt_outs response')
  }
  // `search` is a substring match, so a@x.com would also return aa@x.com.
  const target = email.trim().toLowerCase()
  return body.results.some(
    (r) =>
      r.identifier?.trim().toLowerCase() === target && r.preferences?.['$all'] !== 'OPTED_IN'
  )
}

export async function setMarketingOptOut(
  config: MessagingConfig,
  email: string,
  optedOut: boolean
): Promise<void> {
  const path = optedOut ? '/messaging_preferences/add_opt_out/' : '/messaging_preferences/remove_opt_out/'
  await call(config, path, { method: 'POST', body: { identifier: email } })
}

/** The service-alert switches, read from the person. Absent = on. */
export async function readServiceAlertPreferences(
  config: MessagingConfig,
  distinctId: string
): Promise<Pick<NotificationPreferences, 'publish_failed' | 'connection_expiring' | 'approval_decided'>> {
  const body = (await call(config, '/query/', {
    method: 'POST',
    body: {
      query: {
        kind: 'HogQLQuery',
        query: `SELECT properties.${NOTIFICATION_PERSON_PROPERTY.publish_failed}, properties.${NOTIFICATION_PERSON_PROPERTY.connection_expiring}, properties.${NOTIFICATION_PERSON_PROPERTY.approval_decided} FROM persons WHERE id IN (SELECT person_id FROM person_distinct_ids WHERE distinct_id = {distinct_id}) LIMIT 1`,
        values: { distinct_id: distinctId },
      },
      // A switch flipped a moment ago must not read back from a cache.
      refresh: 'force_blocking',
    },
  })) as { results?: unknown[][] } | null
  if (!body || !Array.isArray(body.results)) {
    throw new PostHogApiError('unexpected query response')
  }
  // No person yet means nothing was ever turned off.
  const [publishFailed, connectionExpiring, approvalDecided] = body.results[0] ?? []
  const isOff = (v: unknown) => v === false || v === 'false'
  return {
    publish_failed: !isOff(publishFailed),
    connection_expiring: !isOff(connectionExpiring),
    approval_decided: !isOff(approvalDecided),
  }
}
