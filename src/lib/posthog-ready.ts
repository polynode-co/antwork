/**
 * Readiness gate for the PostHog SDK.
 *
 * PostHog is initialized from a React effect in `posthog-provider.tsx`, but
 * things worth capturing happen before that effect runs — auth state resolves,
 * profile creation fails, the first pageview lands. Every one of those call
 * sites used to check `posthog.__loaded` once and silently drop the event when
 * init had not finished, which is why the auth failures that were plainly
 * visible in replay console logs never reached Error Tracking.
 *
 * Callers queue work here instead, and it runs as soon as the SDK is up.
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

let ready = false
const waiters = new Set<() => void>()

export function markPostHogReady(): void {
  if (ready) {
    return
  }
  ready = true
  waiters.forEach((run) => run())
  waiters.clear()
}

export function isPostHogReady(): boolean {
  return ready
}

/**
 * Run `task` now if the SDK is already up, otherwise once it is.
 * Returns an unsubscribe for callers that can be torn down before it loads.
 */
export function whenPostHogReady(task: () => void): () => void {
  if (ready) {
    task()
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
  ready = false
  waiters.clear()
}
