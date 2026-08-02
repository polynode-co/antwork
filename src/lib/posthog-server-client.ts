import { PostHog } from 'posthog-node'

/**
 * The one posthog-node client for the Next.js server.
 *
 * Shared by `server-error-reporting.ts` (exceptions) and `server-analytics.ts`
 * (product events) so a Cloud Run instance opens a single connection with a
 * single flush policy, rather than two that can disagree.
 *
 * Lazily constructed so importing either module in a build or a test never
 * opens a connection. Returns null when no key is configured, in which case
 * both callers degrade to silence.
 */
let client: PostHog | null = null

export function getPostHogServerClient(): PostHog | null {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!key) {
    return null
  }

  if (!client) {
    client = new PostHog(key, {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com',
      // Cloud Run can freeze or reclaim an instance the moment a response is
      // sent, so a queue waiting for a batch to fill loses whatever is still in
      // it. Volume here is exceptions and lifecycle events, not a firehose — send each on its
      // own rather than optimising for throughput.
      flushAt: 1,
      flushInterval: 0,
    })
  }

  return client
}

/** Drop the memoized client so tests can re-read the environment. */
export function __resetPostHogServerClientForTests(): void {
  client = null
}
