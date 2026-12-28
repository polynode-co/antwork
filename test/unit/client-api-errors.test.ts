/**
 * `client_api_error` (#2910): every 4xx/5xx the browser gets from our own
 * `/api/*`, from any fetch, with the route collapsed and the body's `code`,
 * throttled per route and status, and the caller's response untouched.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { collapseApiRoute, installClientApiErrorTracking, resetClientApiErrorTracking } from '@/lib/client-api-errors'

const answer = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
  })

let next: Response
const captured: Array<Record<string, unknown>> = []
let clock = 0

beforeEach(() => {
  resetClientApiErrorTracking()
  captured.length = 0
  clock = 1_000_000
  ;(globalThis as unknown as { window: unknown }).window = {
    location: { origin: 'https://antwork.io' },
    fetch: async () => next,
  }
  installClientApiErrorTracking((p) => captured.push(p), () => clock)
})

const call = async (url: string, res: Response, init?: RequestInit) => {
  next = res
  const out = await (globalThis as unknown as { window: { fetch: typeof fetch } }).window.fetch(url, init)
  await new Promise((r) => setTimeout(r, 0))
  return out
}

it('collapses ids out of the route', () => {
  expect(collapseApiRoute('/api/workspace/Ex4mpleWorkspace0001/connections')).toBe('/api/workspace/:id/connections')
  expect(collapseApiRoute('/api/posts/123/publish')).toBe('/api/posts/:id/publish')
  expect(collapseApiRoute('/api/user/subscription')).toBe('/api/user/subscription')
})

it('records a 4xx with its code and a 5xx without one, and hands the response back untouched', async () => {
  const res = await call('/api/socials/x/select', answer(403, { code: 'plan_limit', error: 'No' }), { method: 'post' })
  expect(await res.json()).toEqual({ code: 'plan_limit', error: 'No' })
  await call('https://antwork.io/api/posts/abcdefghijklmnopqrst', answer(500))
  expect(captured).toEqual([
    { route: '/api/socials/x/select', method: 'POST', status: 403, code: 'plan_limit' },
    { route: '/api/posts/:id', method: 'GET', status: 500 },
  ])
})

it('ignores success, other origins and non-API paths', async () => {
  await call('/api/user/subscription', answer(200, {}))
  await call('https://u.antwork.io/e/', answer(500))
  await call('/workspace/abc', answer(404))
  expect(captured).toEqual([])
})

it('names the membership refusal, and no other 404', async () => {
  const id = 'Ex4mpleWorkspace0001'
  const notFound = () => answer(404, { error: 'Workspace not found' })
  const res = await call(`/api/workspace/${id}/social-accounts`, notFound())
  expect(await res.json()).toEqual({ error: 'Workspace not found' })
  await call(`/api/workspace/${id}/recurrences`, notFound())
  await call(`/api/workspace/${id}/media`, notFound())
  await call(`/api/workspace/${id}/social-accounts`, answer(500, { error: 'Failed to load social accounts.' }))
  expect(captured.map((c) => [c.status, c.code])).toEqual([
    [404, 'not_workspace_member'],
    [404, 'not_workspace_member'],
    [404, undefined],
    [500, undefined],
  ])
})

// `not_workspace_member` is read from the route and the status alone, which
// holds while membership is the only thing these two routes answer 404 for.
it.each(['social-accounts', 'recurrences'])('%s answers 404 only to a non-member', (route) => {
  const source = readFileSync(join(process.cwd(), `src/app/api/workspace/[workspaceId]/${route}/route.ts`), 'utf8')
  expect(source.match(/status: 404/g)).toHaveLength(1)
  expect(source).toMatch(/if \(!\(await isWorkspaceMember\(userId, workspaceId\)\)\) \{\s*return NextResponse\.json\([^\n]*status: 404/)
})

it('sends each route and status once a minute',async () => {
  await call('/api/x', answer(500))
  await call('/api/x', answer(500))
  await call('/api/x', answer(502))
  clock += 61_000
  await call('/api/x', answer(500))
  expect(captured.map((c) => c.status)).toEqual([500, 502, 500])
})
