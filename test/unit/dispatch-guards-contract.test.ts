/**
 * What the agent's dispatch routes answer for each post in
 * `test/fixtures/dispatch-guards-contract.json`, now that they run the
 * dispatch guards (`dispatch-guards.ts`).
 *
 * The answers are recorded into the fixture's `answers` (with
 * `DISPATCH_CONTRACT_WRITE=1`). The agent's pytest
 * (`tests/mcp/test_guards_via_next.py`) feeds them to `publish_post` and
 * `schedule_post` with `GUARDS_VIA_NEXT` on, and runs its own guards with it
 * off: both must give the same tool result, bar the differences a case names.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Fixture {
  workspaceId: string
  now: string
  scheduledFor: string
  store: { posts: Record<string, Doc>; media: Doc[]; health: Record<string, Doc[]> }
  answers?: Record<string, Record<string, { status: number; body: Doc }>>
}

process.env.APP_URL = 'https://antwork.io'

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/dispatch-guards-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Fixture
const NOW = new Date(fixture.now)

const toStored = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(toStored)
  if (value && typeof value === 'object') {
    const obj = value as Doc
    if (Object.keys(obj).length === 1 && typeof obj.__ts === 'string') {
      const at = new Date(obj.__ts)
      return { toDate: () => at }
    }
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, toStored(v)]))
  }
  return value
}

let posts: Record<string, Doc>
const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({
      get: async () => ({ id, exists: name === 'posts' && id in posts, data: () => posts[id] }),
      update: async () => undefined,
    }),
    where: (f1: string, _o1: string, v1: unknown) => ({
      where: (f2: string, _o2: string, v2: unknown[]) => ({
        get: async () => ({
          docs: fixture.store.media
            .filter((m) => name === 'media' && m[f1] === v1 && v2.includes(m[f2]))
            .map((m) => ({ id: m.id, data: () => m })),
        }),
      }),
    }),
  }),
}

// The actor check (`internalActorRefusal`) has its own suite, internal-actor.test.ts.
jest.mock('@/lib/mcp/internal-actor', () => ({ internalActorRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({ collection: (n: string) => db.collection(n) }) }))
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => '__delete__' } }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })) }))
jest.mock('@/lib/posts/commit-post', () => ({
  ...jest.requireActual('@/lib/posts/commit-post'),
  commitPost: jest.fn(async () => ({ postId: 'p', quota: {} })),
}))
jest.mock('@/lib/posts/retry-post', () => ({
  requeueFailedPost: jest.fn(async () => ({ scheduledFor: new Date('2026-11-01T12:01:00.000Z'), platform: 'x' })),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'tasks/new'), cancelScheduledPost: jest.fn(async () => true) },
}))

// The account check runs first in every route; its own contract is
// account-guard.test.ts. Here it answers from the store's `health`, the issues
// the agent's tests have always used.
jest.mock('@/lib/posts/account-guard', () => {
  const actual = jest.requireActual('@/lib/posts/account-guard')
  return {
    ...actual,
    accountDispatchRefusal: jest.fn(async (_wid: string, accountId: string | null, _actor: string, verb: string) =>
      actual.refusalFromIssues(JSON.parse(JSON.stringify(fixture.store.health[accountId ?? ''] ?? [])), verb),
    ),
  }
})

import { POST as publishPost } from '@/app/api/internal/workspace/[workspaceId]/publish-post/route'
import { POST as schedulePost } from '@/app/api/internal/workspace/[workspaceId]/schedule-post/route'
import { POST as retryPost } from '@/app/api/internal/workspace/[workspaceId]/retry-post/route'

beforeAll(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout', 'setInterval'] })
})
afterAll(() => jest.useRealTimers())
beforeEach(() => {
  posts = toStored(JSON.parse(JSON.stringify(fixture.store.posts))) as Record<string, Doc>
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Route = (r: any, p: any) => Promise<Response>
const ROUTES: Record<string, { route: Route; body: (postId: string) => Doc; applies: (post: Doc) => boolean }> = {
  'publish-post': { route: publishPost, body: (postId) => ({ postId, actorId: 'u1' }), applies: (p) => p.status !== 'failed' },
  'schedule-post': {
    route: schedulePost,
    body: (postId) => ({ postId, actorId: 'u1', scheduledFor: fixture.scheduledFor }),
    applies: (p) => p.status !== 'failed',
  },
  'retry-post': { route: retryPost, body: (postId) => ({ postId, actorId: 'u1' }), applies: (p) => p.status === 'failed' },
}

const cases = Object.entries(ROUTES).flatMap(([name, r]) =>
  Object.entries(fixture.store.posts)
    .filter(([, post]) => r.applies(post))
    .map(([postId]) => [`${name} ${postId}`, name, postId] as const)
)

describe('dispatch guards contract fixture', () => {
  const write = process.env.DISPATCH_CONTRACT_WRITE === '1'
  const recorded: NonNullable<Fixture['answers']> = {}

  afterAll(() => {
    if (write) {
      fixture.answers = recorded
      writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`)
    }
  })

  it.each(cases)('%s', async (_label, name, postId) => {
    const { route, body } = ROUTES[name]
    const res = await route({ json: async () => body(postId) }, { params: Promise.resolve({ workspaceId: fixture.workspaceId }) })
    const actual = { status: res.status, body: (await res.json()) as Doc }
    ;(recorded[name] ??= {})[postId] = actual
    if (!write) expect(actual).toEqual(fixture.answers?.[name]?.[postId])
  })
})
