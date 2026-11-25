import type { PostHog } from 'posthog-js'

/**
 * Readiness gate for the PostHog SDK, and the only way code reaches it.
 *
 * PostHog is initialized from a React effect in `posthog-provider.tsx`, but
 * things worth capturing happen before that effect runs — auth state resolves,
 * profile creation fails, the first pageview lands. Every one of those call
 * sites used to check `posthog.__loaded` once and silently drop the event when
 * init had not finished, which is why the auth failures that were plainly
 * visible in replay console logs never reached Error Tracking.
 *
 * Callers queue work here instead, and it runs as soon as the SDK is up, with
 * the client handed in. Nothing imports `posthog-js` for its value: the SDK
 * (~119 KB gzipped) is a separate chunk the provider loads once the page has
 * painted (#3355), so a static import anywhere a page renders would put it
 * back in front of the first paint. `first-load-weight.test.ts` holds that.
 *
 * Module-level state rather than React context, because the SDK it guards is a
 * module singleton and capture must not depend on where a caller sits in the
 * tree, or whether it is in the tree at all.
 */

/**
 * Upper bound on queued callbacks. If the SDK never loads — no API key outside
 * prd, or an ad blocker eating the script — the queue would otherwise grow for
 * the life of the page. Dropping the overflow is better than a leak, and the
 * first entries are the most diagnostically useful ones anyway.
 */
const MAX_QUEUED = 50

let client: PostHog | null = null
const waiters = new Set<(posthog: PostHog) => void>()

export function markPostHogReady(posthog: PostHog): void {
  if (client) {
    return
  }
  client = posthog
  waiters.forEach((run) => run(posthog))
  waiters.clear()
}

export function isPostHogReady(): boolean {
  return client !== null
}

/** The SDK if it is up, else null. For reads that cannot wait (`signup-context.ts`). */
export function getPostHog(): PostHog | null {
  return client
}

/**
 * Run `task` now if the SDK is already up, otherwise once it is.
 * Returns an unsubscribe for callers that can be torn down before it loads.
 */
export function whenPostHogReady(task: (posthog: PostHog) => void): () => void {
  if (client) {
    task(client)
    return () => {}
  }

  if (waiters.size >= MAX_QUEUED) {
    return () => {}
  }

  waiters.add(task)
  return () => {
    waiters.delete(task)
  }
}

/** Test seam. Not for application code. */
export function __resetPostHogReadyForTests(): void {
  client = null
  waiters.clear()
}
