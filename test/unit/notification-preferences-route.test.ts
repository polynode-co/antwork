/**
 * Settings → Notifications routes. PostHog is the only store: the marketing
 * switch is its all-marketing opt-out list, the two service alerts are person
 * properties. Pinned: the exact API calls, absent = on, and that an absent key
 * or a PostHog failure is a coded 503/502 rather than a crash or an exception.
 */

import { GET, POST } from '@/app/api/user/notification-preferences/route'
import { captureServer } from '@/lib/server-analytics'
import { serverErrorResponse } from '@/lib/api-error'

const auth = { userId: 'uid-1', decodedToken: { email: 'Ana@Example.com' } as { email?: string } }

jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => auth),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/posthog-server-client', () => ({ getPostHogServerClient: jest.fn(() => ({})) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const capture = captureServer as jest.Mock
const reportError = serverErrorResponse as jest.Mock
const fetchMock = jest.fn()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = (body?: unknown) => ({ json: async () => body, headers: new Headers() }) as any

const json = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }))

function route(
  handlers: Partial<Record<'opt_outs' | 'persons' | 'add' | 'remove', () => Promise<Response>>>
) {
  fetchMock.mockImplementation((url: string) => {
    if (url.includes('/messaging_preferences/opt_outs/')) return handlers.opt_outs!()
    if (url.endsWith('/query/')) return handlers.persons!()
    if (url.includes('/add_opt_out/')) return handlers.add!()
    if (url.includes('/remove_opt_out/')) return handlers.remove!()
    throw new Error(`unexpected ${url}`)
  })
}

beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch
})

beforeEach(() => {
  jest.clearAllMocks()
  process.env.POSTHOG_MESSAGING_API_KEY = 'phx_test'
  process.env.POSTHOG_PROJECT_ID = '12345'
  delete process.env.POSTHOG_API_HOST
  auth.decodedToken = { email: 'Ana@Example.com' }
})

describe('GET /api/user/notification-preferences', () => {
  it('returns all on for a person with no opt-out and no properties', async () => {
    route({
      opt_outs: () => json(200, { count: 0, next: null, previous: null, results: [] }),
      persons: () => json(200, { results: [] }),
    })
    const res = await GET(req())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      preferences: { marketing: true, publish_failed: true, connection_expiring: true, approval_decided: true },
    })

    const urls = fetchMock.mock.calls.map((c) => c[0] as string)
    expect(urls).toContain(
      'https://eu.posthog.com/api/projects/12345/messaging_preferences/opt_outs/?search=Ana%40Example.com&page_size=100'
    )
    const query = fetchMock.mock.calls.find((c) => (c[0] as string).endsWith('/query/'))!
    expect(query[0]).toBe('https://eu.posthog.com/api/projects/12345/query/')
    // The uid travels as a bound value, never spliced into the HogQL.
    const sent = JSON.parse(query[1].body)
    expect(sent.query.values).toEqual({ distinct_id: 'uid-1' })
    expect(sent.query.query).not.toContain('uid-1')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer phx_test')
  })

  it('reads an exact (case-insensitive) opt-out and explicit false properties as off', async () => {
    route({
      opt_outs: () =>
        json(200, {
          results: [
            { identifier: 'ana@example.com', preferences: { $all: 'OPTED_OUT' } },
          ],
        }),
      persons: () =>
        json(200, {
          results: [[false, true, false]],
        }),
    })
    expect(await (await GET(req())).json()).toEqual({
      preferences: { marketing: false, publish_failed: false, connection_expiring: true, approval_decided: false },
    })
  })

  it('ignores substring matches from search', async () => {
    route({
      opt_outs: () => json(200, { results: [{ identifier: 'xana@example.com', preferences: { $all: 'OPTED_OUT' } }] }),
      persons: () => json(200, { results: [] }),
    })
    expect((await (await GET(req())).json()).preferences.marketing).toBe(true)
  })

  it('503s with a code when the key is absent, without calling PostHog', async () => {
    delete process.env.POSTHOG_MESSAGING_API_KEY
    const res = await GET(req())
    expect(res.status).toBe(503)
    expect((await res.json()).code).toBe('notifications_unconfigured')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('502s on a PostHog failure and files no $exception', async () => {
    route({
      opt_outs: () => json(500, {}),
      persons: () => json(200, { results: [] }),
    })
    const res = await GET(req())
    expect(res.status).toBe(502)
    expect((await res.json()).code).toBe('notifications_upstream_failed')
    expect(reportError).not.toHaveBeenCalled()
  })

  it('502s on a network error too', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'))
    expect((await GET(req())).status).toBe(502)
    expect(reportError).not.toHaveBeenCalled()
  })

  it('logs a refused key as a credential problem, apart from an outage', async () => {
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})
    const lines = () => logged.mock.calls.map((c) => c.join(' ')).join('\n')

    route({ opt_outs: () => json(401, {}), persons: () => json(401, {}) })
    expect((await GET(req())).status).toBe(502)
    expect(lines()).toMatch(/\(credential rejected\).*HTTP 401/)
    // The endpoint is named, never the email in its query string.
    expect(lines()).not.toMatch(/example\.com/i)

    logged.mockClear()
    route({ opt_outs: () => json(503, {}), persons: () => json(200, { results: [] }) })
    expect((await GET(req())).status).toBe(502)
    expect(lines()).toMatch(/\(upstream failure\).*opt_outs\/ HTTP 503/)

    expect(reportError).not.toHaveBeenCalled()
    logged.mockRestore()
  })
})

describe('POST /api/user/notification-preferences', () => {
  it('opts out of all marketing with the email as identifier', async () => {
    route({ add: () => json(201, {}) })
    const res = await POST(req({ setting: 'marketing', enabled: false }))
    expect(res.status).toBe(200)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://eu.posthog.com/api/projects/12345/messaging_preferences/add_opt_out/')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ identifier: 'Ana@Example.com' })
    expect(capture).toHaveBeenCalledWith('uid-1', 'notification_preference_changed', {
      setting: 'marketing',
      enabled: false,
    })
  })

  it('opts back in via remove_opt_out', async () => {
    route({ remove: () => json(201, {}) })
    await POST(req({ setting: 'marketing', enabled: true }))
    expect(fetchMock.mock.calls[0][0]).toContain('/messaging_preferences/remove_opt_out/')
  })

  it('does not count a marketing change PostHog refused', async () => {
    route({ add: () => json(403, {}) })
    const res = await POST(req({ setting: 'marketing', enabled: false }))
    expect(res.status).toBe(502)
    expect(capture).not.toHaveBeenCalled()
    expect(reportError).not.toHaveBeenCalled()
  })

  it('writes service-alert switches as a person property on the event', async () => {
    const res = await POST(req({ setting: 'publish_failed', enabled: false }))
    expect(res.status).toBe(200)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(capture).toHaveBeenCalledWith(
      'uid-1',
      'notification_preference_changed',
      { setting: 'publish_failed', enabled: false },
      { set: { notify_publish_failed: false } }
    )

    await POST(req({ setting: 'connection_expiring', enabled: true }))
    expect(capture.mock.calls[1][3]).toEqual({ set: { notify_connection_expiring: true } })
  })

  it('refuses an unknown setting or a non-boolean value', async () => {
    expect((await POST(req({ setting: 'push', enabled: true }))).status).toBe(400)
    expect((await POST(req({ setting: 'marketing', enabled: 'no' }))).status).toBe(400)
    expect((await POST(req(null))).status).toBe(400)
  })

  it('refuses the marketing switch for an account without an email', async () => {
    auth.decodedToken = {}
    const res = await POST(req({ setting: 'marketing', enabled: false }))
    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('notifications_no_email')
  })

  it('503s when the key is absent', async () => {
    delete process.env.POSTHOG_MESSAGING_API_KEY
    expect((await POST(req({ setting: 'publish_failed', enabled: false }))).status).toBe(503)
    expect(capture).not.toHaveBeenCalled()
  })
})
