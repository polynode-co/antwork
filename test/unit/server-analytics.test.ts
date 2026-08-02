/**
 * Server events bypass the browser's opt-out entirely, so they must self-tag.
 *
 * `posthog.opt_out_capturing()` flips a flag inside the visitor's own SDK.
 * The server runs a different posthog-node client that never sees it — which
 * is how `mcp_session_started` and tool-call events from the team's own
 * accounts arrived with no marking of any kind. Internal accounts were counted
 * as customers before the browser opt-out; this is that problem returning
 * server-side.
 * `tester-1@example.com` within hours of server capture shipping, with no
 *
 * Tagged, never dropped: dropping is what made prd unverifiable for the only
 * person able to verify it.
 */

const captured: unknown[] = []
const flush = jest.fn().mockResolvedValue(undefined)

jest.mock('@/lib/posthog-server-client', () => ({
  getPostHogServerClient: () => ({
    capture: (payload: unknown) => captured.push(payload),
    flush,
  }),
}))

const userDoc = jest.fn()
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: userDoc }) }),
  }),
}))

import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'

type Payload = { properties: Record<string, unknown>; distinctId: string; event: string }

describe('captureServer internal tagging', () => {
  beforeEach(() => {
    captured.length = 0
    userDoc.mockReset()
    jest.resetModules()
  })

  it('tags an internal account rather than dropping the event', async () => {
    userDoc.mockResolvedValue({ data: () => ({ email: 'tester-1@example.com' }) })

    await captureServer('uid-internal', EVENTS.POST_PUBLISHED, { platform: 'x' })

    expect(captured).toHaveLength(1)
    const payload = captured[0] as Payload
    expect(payload.properties.is_internal).toBe(true)
    // The event still carries its real payload; tagging is not redaction.
    expect(payload.properties.platform).toBe('x')
  })

  it('tags a customer false rather than leaving the property absent', async () => {
    // Absent is not false — a missing property cannot be filtered on.
    userDoc.mockResolvedValue({ data: () => ({ email: 'someone@gmail.com' }) })

    await captureServer('uid-customer', EVENTS.POST_PUBLISHED)

    expect((captured[0] as Payload).properties.is_internal).toBe(false)
  })

  it('does not fail the request when the lookup throws', async () => {
    // This sits in the publish worker. A Firestore blip must not fail a
    // publish that already succeeded.
    userDoc.mockRejectedValue(new Error('firestore unavailable'))

    await expect(captureServer('uid-1', EVENTS.POST_PUBLISHED)).resolves.toBeUndefined()
    expect((captured[0] as Payload).properties.is_internal).toBe(false)
  })

  it('memoizes so the hot path does one lookup per user', async () => {
    userDoc.mockResolvedValue({ data: () => ({ email: 'tester-2@example.com' }) })

    await captureServer('uid-repeat', EVENTS.POST_PUBLISHED)
    await captureServer('uid-repeat', EVENTS.POST_PUBLISHED)
    await captureServer('uid-repeat', EVENTS.POST_PUBLISHED)

    expect(userDoc).toHaveBeenCalledTimes(1)
    expect(captured).toHaveLength(3)
  })

  it('is a no-op without a distinct id', async () => {
    // An event with no person cannot be joined to anything and is worse than
    // no event, because it inflates counts.
    await captureServer(undefined, EVENTS.POST_PUBLISHED)
    expect(captured).toHaveLength(0)
  })
})
