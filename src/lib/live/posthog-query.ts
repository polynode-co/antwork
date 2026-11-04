/**
 * HogQL against the prd PostHog project, for the public live widgets
 * (`agent-ticker.ts`, `published-by-day.ts`). Read-only: the key is a
 * personal API key scoped to `query:read`.
 */

export interface QueryConfig {
  key: string
  url: string
}

/** Null without POSTHOG_QUERY_API_KEY (every environment until it is set). */
export function queryConfig(): QueryConfig | null {
  const key = process.env.POSTHOG_QUERY_API_KEY
  if (!key) return null
  const host = (process.env.POSTHOG_API_HOST || 'https://eu.posthog.com').replace(/\/$/, '')
  const project = process.env.POSTHOG_PROJECT_ID
  if (!project) return null
  return { key, url: `${host}/api/projects/${project}/query/` }
}

const TIMEOUT_MS = 8_000

export async function hogql(config: QueryConfig, query: string, name: string): Promise<unknown[][]> {
  const res = await fetch(config.url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { kind: 'HogQLQuery', query }, name }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`PostHog query HTTP ${res.status}`)
  const body = (await res.json()) as { results?: unknown[][] }
  return Array.isArray(body.results) ? body.results : []
}

/** Real people only: internal accounts carry `is_internal`. */
export const NOT_INTERNAL = '(properties.is_internal IS NULL OR properties.is_internal != true)'
