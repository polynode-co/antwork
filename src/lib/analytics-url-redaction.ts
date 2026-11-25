/**
 * Strips secrets and ids from the URLs we hand to analytics (#3333).
 *
 * Connect links from an AI assistant (`connect-links.ts`) open
 * `/connect/<platform>?workspaceId=…&userId=…&mcpToken=…`, and PostHog copies
 * the page URL into `$current_url`, `$initial_current_url`, `$referrer`, web
 * vitals and the replay's page `href`. That put signed connect tokens into
 * analytics and split every page report into one row per token. The same holds
 * for Firebase's `oobCode`, OAuth `code`/`state`, the client-link token in
 * `/client/<token>` and the invite token in `/invite/<token>`.
 *
 * Applied in `before_send` (every event, both inits) and in the replay's
 * `maskCapturedNetworkRequestFn`, which posthog-js also runs on the page `href`
 * it records. `client` and `utm_*` stay: they are what the reports group by.
 */

/** Query parameters whose value is a credential or an id. Compared lower-cased. */
export const REDACTED_QUERY_PARAMS = [
  // Credentials
  'mcpToken',
  'token',
  'ticket',
  'clientToken',
  'oobCode',
  'code',
  'state',
  'apiKey',
  'api_key',
  'access_token',
  'id_token',
  'refresh_token',
  'sessionId',
  'session_id',
  // Ids of a person or a workspace
  'userId',
  'uid',
  'workspaceId',
  'accountId',
] as const

const REDACTED = new Set(REDACTED_QUERY_PARAMS.map((p) => p.toLowerCase()))

/**
 * Path segments that are a token: `/client/<token>` (client connect links),
 * `/invite/<token>` (team invites), `/api/c/<code>` (short connect links).
 */
const PATH_TOKEN = /(\/(?:client|invite)|\/api\/c)\/[^/?#]+/g

const PLACEHOLDER_ORIGIN = 'http://redact.invalid'

/**
 * The URL without its credentials and ids. Absolute URLs and root-relative
 * paths are rewritten; anything else, and any URL that holds nothing to strip,
 * comes back unchanged (byte for byte, so untouched URLs keep grouping as
 * they did).
 */
export function redactUrl(value: string): string {
  const absolute = /^https?:\/\//i.test(value)
  if (!absolute && !value.startsWith('/')) return value
  if (value.startsWith('//')) return value

  let url: URL
  try {
    url = new URL(value, PLACEHOLDER_ORIGIN)
  } catch {
    // error-reporting: log-only — not a URL after all; nothing to strip.
    return value
  }

  let changed = false

  const pathname = url.pathname.replace(PATH_TOKEN, '$1/:token')
  if (pathname !== url.pathname) {
    url.pathname = pathname
    changed = true
  }

  for (const name of Array.from(new Set(url.searchParams.keys()))) {
    if (REDACTED.has(name.toLowerCase())) {
      url.searchParams.delete(name)
      changed = true
    }
  }

  if (!changed) return value
  return absolute ? url.toString() : `${url.pathname}${url.search}${url.hash}`
}

const MAX_DEPTH = 6

/**
 * Every URL-shaped string in `value`, at any depth (web vitals nest the page
 * URL in `$web_vitals_LCP_event.$current_url`; exception frames carry it as
 * `filename`), passed through `redactUrl`. Returns the same object when
 * nothing changed.
 */
export function redactUrlsDeep<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return redactUrl(value) as T
  if (depth >= MAX_DEPTH || value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    let changed = false
    const next = value.map((item) => {
      const redacted = redactUrlsDeep(item, depth + 1)
      if (redacted !== item) changed = true
      return redacted
    })
    return (changed ? next : value) as T
  }
  // Leave class instances (Date, Headers, Error) alone; only plain records.
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return value
  let changed = false
  const next: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const redacted = redactUrlsDeep(item, depth + 1)
    if (redacted !== item) changed = true
    next[key] = redacted
  }
  return (changed ? next : value) as T
}
