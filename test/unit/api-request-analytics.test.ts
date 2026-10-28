/**
 * `api_request`: one event per authenticated `/api/v1/*` call, and
 * `surface: api` on everything captured while one runs.
 *
 * Added 2026-10-28, when nothing could say whether a key holder's posts came through the API.
 * Pinned here:
 * every route is wrapped under its own template (a new route that is not
 * fails), what the event carries, that keyless calls record nothing, and that
 * a post scheduled inside a v1 request reads `surface: api` rather than `app`.
 */

import fs from 'fs'
import path from 'path'
import { NextResponse, type NextRequest } from 'next/server'

const capture = jest.fn()
jest.mock('@/lib/posthog-server-client', () => ({ getPostHogServerClient: () => ({ capture }) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ get: async () => ({ data: () => ({ email: 'someone@example.com' }) }) }) }) }),
}))

import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics'
import { noteApiV1Principal } from '@/lib/api-v1/request-context'
import { apiError } from '@/lib/api-v1/errors'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'

const ROOT = path.join(process.cwd(), 'src/app/api/v1')
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
const principal = { keyId: 'key_1', ownerId: 'uid-1', scopes: ['read', 'write'] as ('read' | 'write')[] }
const req = {} as NextRequest

function routeFiles(dir = ROOT): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) return routeFiles(full)
    return e.name === 'route.ts' ? [full] : []
  })
}

/** `src/app/api/v1/posts/[postId]/route.ts` → `/v1/posts/{postId}` */
function template(file: string): string {
  const rel = path.relative(path.join(process.cwd(), 'src/app/api'), path.dirname(file))
  return '/' + rel.split(path.sep).join('/').replace(/\[([^\]]+)\]/g, '{$1}')
}

const events = (name: string) => capture.mock.calls.map((c) => c[0]).filter((e) => e.event === name)

beforeEach(() => capture.mockReset())

describe('every v1 route is wrapped', () => {
  const files = routeFiles()

  it('finds the routes at all', () => {
    expect(files.length).toBeGreaterThanOrEqual(15)
  })

  it.each(files.map((f) => [path.relative(ROOT, f), f]))('%s exports each method through the wrapper', (_, file) => {
    const src = fs.readFileSync(file, 'utf8')
    // A plain `export async function GET` is a handler the event never sees.
    expect(src).not.toMatch(/export\s+async\s+function\s+(GET|POST|PUT|PATCH|DELETE)\b/)
    const exported = METHODS.filter((m) => new RegExp(`export\\s+const\\s+${m}\\b`).test(src))
    expect(exported.length).toBeGreaterThan(0)
    for (const m of exported) {
      expect(src).toContain(`export const ${m} = withApiRequestAnalytics('${m} ${template(file)}', `)
    }
  })
})

describe('the api_request event', () => {
  it('records the endpoint, status and key for an authenticated call', async () => {
    const handler = withApiRequestAnalytics('GET /v1/usage', async () => {
      noteApiV1Principal(principal)
      return NextResponse.json({ ok: true })
    })
    const res = await handler(req)
    expect(res.status).toBe(200)
    const [e] = events(EVENTS.API_REQUEST)
    expect(e).toMatchObject({
      distinctId: 'uid-1',
      properties: { endpoint: 'GET /v1/usage', status: 200, ok: true, error_code: null, key_id: 'key_1', surface: 'api' },
    })
    expect(typeof e.properties.duration_ms).toBe('number')
  })

  it('reads the error code from the v1 envelope and leaves the body readable', async () => {
    const handler = withApiRequestAnalytics('POST /v1/posts', async () => {
      noteApiV1Principal(principal)
      return apiError(429, 'rate_limit_error', 'rate_limit_burst', 'Too many requests.')
    })
    const res = await handler(req)
    expect(events(EVENTS.API_REQUEST)[0].properties).toMatchObject({ status: 429, ok: false, error_code: 'rate_limit_burst' })
    expect((await res.json()).error.code).toBe('rate_limit_burst')
  })

  it('records nothing for a call with no valid key', async () => {
    const handler = withApiRequestAnalytics('GET /v1/posts', async () =>
      apiError(401, 'authentication_error', 'api_key_unknown', 'Invalid API key.'),
    )
    expect((await handler(req)).status).toBe(401)
    expect(events(EVENTS.API_REQUEST)).toHaveLength(0)
  })

  it('passes the route context through unchanged', async () => {
    const handler = withApiRequestAnalytics(
      'GET /v1/posts/{postId}',
      async (_r: NextRequest, ctx: { params: Promise<{ postId: string }> }) =>
        NextResponse.json({ id: (await ctx.params).postId }),
    )
    const res = await handler(req, { params: Promise.resolve({ postId: 'p1' }) })
    expect(await res.json()).toEqual({ id: 'p1' })
  })
})

describe('surface', () => {
  it('is api for anything captured inside a v1 request, so API posts are not counted as the web app', async () => {
    const handler = withApiRequestAnalytics('POST /v1/posts/{postId}/schedule', async () => {
      noteApiV1Principal(principal)
      await captureServer('uid-1', EVENTS.POST_SCHEDULED, { post_id: 'p1' })
      return NextResponse.json({ ok: true })
    })
    await handler(req)
    expect(events(EVENTS.POST_SCHEDULED)[0].properties.surface).toBe('api')
  })

  it('stays app outside one, and an explicit surface still wins', async () => {
    await captureServer('uid-1', EVENTS.POST_SCHEDULED, { post_id: 'p2' })
    await captureServer('uid-1', EVENTS.POST_CREATED, { post_id: 'p3' }, undefined, { surface: 'mcp' })
    expect(events(EVENTS.POST_SCHEDULED)[0].properties.surface).toBe('app')
    expect(events(EVENTS.POST_CREATED)[0].properties.surface).toBe('mcp')
  })
})
