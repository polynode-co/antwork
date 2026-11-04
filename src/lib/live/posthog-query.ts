/**
 * HogQL against the prd PostHog project, for `/live`'s chart
 * (`published-by-day.ts`). Read-only: the key is a
 * personal API key scoped to `query:read`.
 */

export interface QueryConfig {
  key: string
  url: string
}

/**
 * Null without a key. `POSTHOG_QUERY_API_KEY` if set, else the messaging key
 * prd already has (`POSTHOG_MESSAGING_API_KEY`, the lifecycle-email sync's),
 * which was given `query:read` on 2026-11-04 so /live needed no new secret.
 */
export function queryConfig(): QueryConfig | null {
  const key = process.env.POSTHOG_QUERY_API_KEY || process.env.POSTHOG_MESSAGING_API_KEY
  if (!key) return null
  const host = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
  const project = process.env.POSTHOG_PROJECT_ID
  if (!project) return null
  return { key, url: `${host}/api/projects/${project}/query/` }
}

const TIMEOUT_MS = 8_000

/** `/live`'s ISR window, which the PostHog read follows. */
export const LIVE_REVALIDATE_SECONDS = 300

export async function hogql(config: QueryConfig, query: string, name: string): Promise<unknown[][]> {
  const res = await fetch(config.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, name }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // Cached as long as `/live` itself (ISR, 300s). `no-store` here turns the
    // static page dynamic at its first revalidation and throws
    // "Page changed from static to dynamic at runtime".
    next: { revalidate: LIVE_REVALIDATE_SECONDS },
  })
  if (!res.ok) throw new Error(`PostHog query HTTP ${res.status}`)
  const body = (await res.json()) as { results?: unknown[][] }
  return Array.isArray(body.results) ? body.results : []
}

/** Real people only: internal accounts carry `is_internal`. */
export const NOT_INTERNAL = '(properties.is_internal IS NULL OR properties.is_internal != true)'
