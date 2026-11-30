import { getPostHogServerClient } from '@/lib/posthog-server-client'
import { getAdminDb } from '@/lib/firebase-admin'
import { isInternalEmail } from '@/lib/internal-accounts'
import type { EventName } from '@/lib/events'
import { currentApiV1Request } from '@/lib/api-v1/request-context'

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
 * Per-pod cache of "is this uid an internal account".
 *
 * Server events bypass the browser's opt-out entirely — `opt_out_capturing()`
 * sets a flag in the visitor's own SDK, and posthog-node is a different client
 * that never sees it. Measured 2026-08-02, hours after the server capture
 * shipped: prd already held `mcp_session_started` and tool-call events
 * attributed to the founder's `@polynode.co` address with no marking. That
 * is the same pollution the opt-out was built to remove, on the surface that
 * will carry the most volume.
 *
 * Resolved by email rather than a configured UID list: the email rule is one
 * domain plus a few addresses, while the equivalent UID list grows with every
 * internal account created.
 *
 * One Firestore read per uid per pod lifetime, then memoized. Unbounded only in
 * the number of distinct users a pod serves, which is bounded by the user base.
 */
const internalByUid = new Map<string, boolean>()

export async function isInternalUser(distinctId: string): Promise<boolean> {
  const cached = internalByUid.get(distinctId)
  if (cached !== undefined) {
    return cached
  }
  try {
    const snap = await getAdminDb().collection('users').doc(distinctId).get()
    const result = isInternalEmail(snap.data()?.email)
    internalByUid.set(distinctId, result)
    return result
  } catch {
    // error-reporting: log-only — and it must stay that way: this runs inside
    // the analytics path, so reporting a failure here would need the very
    // client that just failed. Returning false keeps the event and tags it
    // external; the result is deliberately not cached, so a transient Firestore
    // error cannot pin a user as external for the pod's lifetime.
    return false
  }
}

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
/**
 * Update a person's properties without emitting a product event.
 *
 * `$set` normally rides on an event, which is wrong for facts that change with
 * no user action behind them — a subscription renewing, for instance. Attaching
 * those to an event would put "did nothing, card was charged" into the same
 * funnels as real activity. `identify` is the primitive for person-only writes.
 *
 * Never throws. Must be awaited, for the same Cloud Run reason as below.
 */
export async function identifyServer(
  distinctId: string | undefined | null,
  properties: Record<string, unknown>
): Promise<void> {
  const posthog = getPostHogServerClient()
  if (!posthog || !distinctId || Object.keys(properties).length === 0) {
    return
  }

  try {
    posthog.identify({ distinctId, properties })
    await posthog.flush()
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    console.error('[server-analytics] failed to identify', error)
  }
}

/**
 * Link the browser's anonymous PostHog id to `distinctId`, and wait for it.
 *
 * For `sign_up` only, which is the one server event that can reach PostHog
 * before the browser's own `$identify`. The project runs persons-on-events
 * (`person_id_override_properties_on_events`), so every event stores the
 * person's properties AS OF INGESTION. A `sign_up` that lands first snapshots a
 * bare uid person, and every insight breaking signups down by
 * `$initial_referring_domain` / `$initial_utm_*` reads that snapshot, not the
 * person. The person itself is fine: the later merge fills it in. With identify first, the
 * snapshot carries first touch; with `sign_up` first, it does not.
 *
 * Sent before the event, this `$identify` puts the anonymous person behind the
 * uid first, so `sign_up` snapshots first touch too. A later browser
 * `$identify` for the same pair is a no-op.
 *
 * Never throws. Must be awaited, and before the event it precedes.
 */
export async function linkAnonymousVisitor(
  distinctId: string | undefined | null,
  anonDistinctId: string | undefined
): Promise<void> {
  const posthog = getPostHogServerClient()
  if (!posthog || !distinctId || !anonDistinctId || anonDistinctId === distinctId) {
    return
  }

  try {
    posthog.identify({ distinctId, properties: { $anon_distinct_id: anonDistinctId } })
    await posthog.flush()
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // the cost is one signup without first touch, as before this existed
    console.error('[server-analytics] failed to link anonymous visitor', error)
  }
}

/**
 * Event properties a caller may set — which is everything except the four this
 * function stamps itself.
 *
 * Those four are spread over, not merged with, so a caller passing one used to
 * lose it silently. Two did: `social_connect_started` sent `web | mcp` and
 * `quota_limit_reached` sent the surface that decides its whole breakdown, and
 * both read `app` for every event in production from the day they shipped.
 * Nothing failed and no test caught it, because the wrong value is a perfectly
 * plausible one.
 *
 * `never` turns that into a compile error at the call site. It forecloses the
 * class rather than the two instances of it: the next event that wants a
 * surface has to pick its own property name, which is the right answer anyway
 * (see `signup_surface`, and the note on `origin` in social-connect-analytics).
 */
type ServerEventProperties = Record<string, unknown> & {
  surface?: never
  app_env?: never
  server?: never
  is_internal?: never
}

export async function captureServer(
  distinctId: string | undefined | null,
  event: EventName,
  properties?: ServerEventProperties,
  person?: { set?: Record<string, unknown>; setOnce?: Record<string, unknown>; unset?: string[] },
  /**
   * `surface` for an event the app records on another surface's behalf: a
   * draft the agent service hands to Next.js is still an MCP `post_created`,
   * and every funnel splits on this. Defaults to `api` inside a `/api/v1`
   * request (`request-context.ts`), so a post the REST API schedules is not
   * counted as the web app's, and to `app` everywhere else.
   */
  options?: { surface?: 'mcp' | 'api' }
): Promise<void> {
  const posthog = getPostHogServerClient()
  if (!posthog || !distinctId) {
    return
  }

  try {
    // Tagged, not dropped. Dropping server events would make prd unverifiable
    // for the only person who can verify it — the exact trap the browser-side
    // opt-out fell into. NOTE: do NOT add `is_internal` to the DEV project's
    // test-account filter; dev is where instrumentation gets proven, and the
    // founder is its only user.
    const isInternal = await isInternalUser(distinctId)

    posthog.capture({
      distinctId,
      event,
      properties: {
        ...properties,
        // Every funnel query splits on this. The browser sets it as a super
        // property; server events have to carry it explicitly.
        surface: options?.surface ?? (currentApiV1Request() ? 'api' : 'app'),
        server: true,
        is_internal: isInternal,
        // The server is authoritative for facts the browser cannot see —
        // whether an account is connected, what plan someone is on — and it
        // does not need the user to open a page for the value to be correct.
        ...(person?.set ? { $set: person.set } : {}),
        ...(person?.setOnce ? { $set_once: person.setOnce } : {}),
        // `identify` cannot carry this: posthog-node rebuilds its payload from
        // `$set`/`$set_once` only, so a person property is removed by an event.
        ...(person?.unset?.length ? { $unset: person.unset } : {}),
      },
    })
    // `flushAt: 1` queues the send immediately, but the HTTP request is still
    // in flight when this returns — flush() is what actually waits for it.
    await posthog.flush()
  } catch (error) {
    // error-reporting: log-only — reporting an analytics failure needs analytics;
    // /health carries the bridge counters instead
    // Analytics must never break the request that triggered it. A publish that
    // succeeded must still report success to Cloud Tasks.
    console.error('[server-analytics] failed to capture', event, error)
  }
}
