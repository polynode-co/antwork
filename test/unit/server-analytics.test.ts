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

/**
 * `surface` is server-stamped and reserved.
 *
 * It is spread over, not merged with, whatever the caller passed — so a caller
 * sending its own `surface` lost it silently. Two did, from the day they
 * shipped: `social_connect_started` (`web | mcp`) and `quota_limit_reached`
 * (the breakdown its whole comment is about). Both read `app` for every
 * event in prd. Nothing failed; the wrong value is a plausible one.
 *
 * `ServerEventProperties` types the four stamped keys as `never`, so this is
 * now a compile error rather than lost data. These tests hold the runtime half
 * — that the stamp still wins — and the naming half, so the next event that
 * wants a surface picks its own name instead of quietly reopening this.
 */
describe('reserved server-stamped properties', () => {
  beforeEach(() => {
    captured.length = 0
    userDoc.mockReset()
    userDoc.mockResolvedValue({ data: () => ({ email: 'someone@example.com' }) })
  })

  it('stamps surface on every event', async () => {
    await captureServer('uid-1', EVENTS.POST_PUBLISHED, { platform: 'linkedin' })
    expect((captured[0] as Payload).properties.surface).toBe('app')
  })

  it('keeps server and is_internal server-owned, and sends no app_env', async () => {
    await captureServer('uid-1', EVENTS.POST_PUBLISHED, { platform: 'x' })

    const { properties } = captured[0] as Payload
    expect(properties.server).toBe(true)
    expect(properties.is_internal).toBe(false)
    // Dev and prd are separate PostHog projects; it read `prd` on every prd event.
    expect(properties).not.toHaveProperty('app_env')
  })

  it('no analytics helper sends a bare `surface` into captureServer', () => {
    // The type makes this uncompilable, but the type cannot explain itself in a
    // review. This names the rule and points at the two events it was written
    // for, so a rename back reads as a deliberate act rather than a tidy-up.
    const fs = require('fs') as typeof import('fs')
    const path = require('path') as typeof import('path')

    const libDir = path.join(process.cwd(), 'src/lib')
    const helpers = fs
      .readdirSync(libDir)
      // server-analytics.ts is the one that does the stamping, so its own
      // `surface: 'app'` is the thing being protected, not a violation.
      .filter((f: string) => f.endsWith('-analytics.ts') && f !== 'server-analytics.ts')

    // Guards against the helpers being moved or renamed out from under this.
    expect(helpers.length).toBeGreaterThanOrEqual(3)

    for (const file of helpers) {
      const source = fs.readFileSync(path.join(libDir, file), 'utf8')

      // Only the properties argument counts. A helper is free to take a
      // parameter *named* `surface` — `captureSocialConnectStarted` does, and
      // renaming it would churn eight connect routes for nothing. What must
      // not happen is that name reaching the emitted object.
      for (const afterCall of source.split('captureServer(').slice(1)) {
        const propertiesArg = afterCall.slice(0, afterCall.indexOf('})'))
        expect(propertiesArg).not.toMatch(/\bsurface:/)
      }
    }

    const quota = fs.readFileSync(path.join(libDir, 'quota-helpers.ts'), 'utf8')
    expect(quota).toContain('quota_surface: input.surface')

    const connect = fs.readFileSync(path.join(libDir, 'social-connect-analytics.ts'), 'utf8')
    expect(connect).toContain('connect_surface: args.surface')
  })
})

/**
 * A person property is removed by an event's `$unset`: posthog-node's
 * `identify` rebuilds its payload from `$set`/`$set_once` and drops anything
 * else. Account deletion relies on it to take `email` off the person (#3215).
 */
describe('person unset', () => {
  beforeEach(() => {
    captured.length = 0
    userDoc.mockReset()
    userDoc.mockResolvedValue({ data: () => ({ email: 'someone@example.com' }) })
  })

  it('sends $unset alongside $set', async () => {
    await captureServer('uid-1', EVENTS.USER_ACCOUNT_DELETED, {}, {
      set: { account_disabled: true },
      unset: ['email'],
    })

    const { properties } = captured[0] as Payload
    expect(properties.$set).toEqual({ account_disabled: true })
    expect(properties.$unset).toEqual(['email'])
  })

  it('sends no $unset when there is nothing to remove', async () => {
    await captureServer('uid-1', EVENTS.POST_PUBLISHED, {}, { set: { a: 1 }, unset: [] })
    expect((captured[0] as Payload).properties).not.toHaveProperty('$unset')
  })
})
