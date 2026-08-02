import { getPostHogServerClient } from '@/lib/posthog-server-client'
import type { EventName } from '@/lib/events'

/**
 * Product events from Next.js API routes.
 *
 * Exists because some of the truths this product cares about are only knowable
 * on the server, long after the browser has gone. A scheduled post publishes
 * hours later from a Cloud Task; there is no page open to capture it, so
 * `post_published` used to fire only for the synchronous "post now" path and a
 * scheduled post that actually went out produced no event at all. Publish
 * failures produced nothing either.
 *
 * The client half is `src/lib/analytics.ts`. Both key on the Firebase UID, so
 * events join onto one person regardless of which side emitted them.
 */

/**
 * Send one event. Never throws.
 *
 * MUST be awaited before the route returns. Cloud Run stops giving an instance
 * CPU once the response is written, so an un-awaited send is routinely lost —
 * the same reason `reportServerError` awaits `captureExceptionImmediate`.
 *
 * `distinctId` is the Firebase UID (`post.ownerId` on the publish path). An
 * event without one cannot be joined to a person and is close to worthless, so
 * a missing id is a no-op rather than an anonymous event.
 */
export async function captureServer(
  distinctId: string | undefined | null,
  event: EventName,
  properties?: Record<string, unknown>
): Promise<void> {
  const posthog = getPostHogServerClient()
  if (!posthog || !distinctId) {
    return
  }

  try {
    posthog.capture({
      distinctId,
      event,
      properties: {
        ...properties,
        // Every funnel query splits on this. The browser sets it as a super
        // property; server events have to carry it explicitly.
        surface: 'app',
        app_env: process.env.NEXT_PUBLIC_ENV ?? 'unknown',
        server: true,
      },
    })
    // `flushAt: 1` queues the send immediately, but the HTTP request is still
    // in flight when this returns — flush() is what actually waits for it.
    await posthog.flush()
  } catch (error) {
    // Analytics must never break the request that triggered it. A publish that
    // succeeded must still report success to Cloud Tasks.
    console.error('[server-analytics] failed to capture', event, error)
  }
}
