/**
 * The internal `update-post` route: MCP `update_post`, written by `updatePost`
 * (the composer's edit) in its MCP modes.
 *
 * The cases in `test/fixtures/update-post-contract.json` carry the request the
 * agent sends for each tool call (recorded by its pytest). They run through
 * the route against an in-memory Firestore, and the response and the post as
 * the route left it must equal the committed `expected`. The agent's pytest
 * (`tests/mcp/test_update_writes_via_next.py`) feeds those answers to the tool
 * with the switch on and runs the old Python with it off: both must give the
 * same tool result and leave the same post. So this file pins the TS, and that
 * one pins it to the Python.
 *
 * `UPDATE_CONTRACT_WRITE=1 npx jest internal-update-post` rewrites `expected`.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Case {
  name: string
  args: Doc
  commit?: 'daily_cap' | 'quota' | 'posting_guard'
  request?: Doc
  expected?: { status: number; body: Doc; post: Doc }
}
interface Store {
  accounts: Record<string, Doc>
  posts: Record<string, Doc>
  media: Doc[]
  pinterestBoards: Record<string, Array<{ id: string; name: string }>>
  boardCreate: Record<string, { board?: { id: string; name: string }; status?: number; message?: string }>
}

process.env.APP_URL = 'https://antwork.io'

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/update-post-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  workspaceId: string
  actorId: string
  now: string
  store: Store
  cases: Case[]
}
const NOW = new Date(fixture.now)

// ---------------------------------------------------------------------------
// In-memory Firestore. `{__ts: iso}` in the fixture is a Timestamp.
// ---------------------------------------------------------------------------

class FakeTimestamp {
  constructor(readonly iso: string) {}
  toDate() {
    return new Date(this.iso)
  }
}
const DELETE = { __delete: true }

const load = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(load)
  if (value && typeof value === 'object') {
    const obj = value as Doc
    if (Object.keys(obj).length === 1 && typeof obj.__ts === 'string') return new FakeTimestamp(obj.__ts)
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, load(v)]))
  }
  return value
}

const dump = (value: unknown): unknown => {
  if (value instanceof FakeTimestamp) return { __ts: value.toDate().toISOString() }
  if (value instanceof Date) return { __ts: value.toISOString() }
  if (Array.isArray(value)) return value.map(dump)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value as Doc).map(([k, v]) => [k, dump(v)]))
  return value
}

function apply(doc: Doc, fields: Doc, merge = false) {
  for (const [path, value] of Object.entries(fields)) {
    const parts = merge ? [path] : path.split('.')
    const leaf = parts.pop()!
    let node = doc
    for (const part of parts) node = (node[part] ??= {}) as Doc
    if (value === DELETE) delete node[leaf]
    else node[leaf] = value
  }
}

let store: Store
let tasks: { minted: string[]; cancelled: string[] }
let currentCase: Case | undefined

const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({
      get: async () => {
        const rows = name === 'posts' ? store.posts : name === 'social_accounts' ? store.accounts : null
        if (!rows) throw new Error(`unexpected get on ${name}`)
        // A copy, as Firestore hands one back: later writes must not reach it.
        return { id, exists: id in rows, data: () => (id in rows ? (load(dump(rows[id])) as Doc) : undefined) }
      },
      update: async (fields: Doc) => {
        if (name !== 'posts' || !(id in store.posts)) throw new Error(`unexpected update on ${name}/${id}`)
        apply(store.posts[id], fields)
      },
    }),
    where: (f1: string, _op1: string, v1: unknown) => ({
      where: (f2: string, _op2: string, v2: unknown[]) => ({
        get: async () => {
          if (name !== 'media') throw new Error(`unexpected query on ${name}`)
          const rows = store.media.filter((m) => m[f1] === v1 && v2.includes(m[f2]))
          return { docs: rows.map((m) => ({ id: m.id, data: () => m })) }
        },
      }),
    }),
  }),
}

// These tests are about Free's window: the owner's plan schedules up to 30 days ahead.
jest.mock('@/lib/billing/analytics-access', () => ({
  ...jest.requireActual('@/lib/billing/analytics-access'),
  ownerScheduleAheadDays: jest.fn(async () => 30),
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection: (n: string) => db.collection(n) })) }))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => DELETE },
  Timestamp: {
    now: () => new FakeTimestamp(NOW.toISOString()),
    fromDate: (d: Date) => new FakeTimestamp(d.toISOString()),
  },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => actor === 'u1' && wid === 'ws1'),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: {
    schedulePost: jest.fn(async (postId: string) => {
      tasks.minted.push(postId)
      return 'tasks/new'
    }),
    cancelScheduledPost: jest.fn(async (name: string) => {
      tasks.cancelled.push(name)
      return true
    }),
  },
}))
jest.mock('@/lib/posts/commit-post', () => {
  const actual = jest.requireActual('@/lib/posts/commit-post')
  return { ...actual, commitPost: jest.fn() }
})
// The repeat check on an in-place text edit reads the account's committed
// posts; `posting-guards.test.ts` pins it, here it answers per test.
jest.mock('@/lib/posts/posting-guards', () => {
  const actual = jest.requireActual('@/lib/posts/posting-guards')
  return { ...actual, assertNotDuplicate: jest.fn(async () => undefined) }
})
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async (a: { id: string }) => a.id) }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/boards', () => {
  const actual = jest.requireActual('@/lib/platforms/pinterest/boards')
  return { ...actual, listPinterestBoards: jest.fn(), createPinterestBoard: jest.fn() }
})

import { POST } from '@/app/api/internal/workspace/[workspaceId]/update-post/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { captureServer } from '@/lib/server-analytics'
import { reportServerError } from '@/lib/server-error-reporting'
import { CloudTasksService } from '@/services/cloud-tasks-service'
import { commitPost, PostQuotaExceededError } from '@/lib/posts/commit-post'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'
import { assertNotDuplicate, PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { createPinterestBoard, listPinterestBoards, PinterestBoardCreateError } from '@/lib/platforms/pinterest/boards'
import { EVENTS } from '@/lib/events'
import type { QuotaSnapshot } from '@/lib/quota-helpers'

const WID = fixture.workspaceId

function refusalFor(kind: NonNullable<Case['commit']>, platform: string, postId: string): Error {
  if (kind === 'daily_cap') {
    return new DailyCapRefusal({ platform, cap: 3, tier: 'free', paidCap: 10, nextFreeAt: new Date('2026-11-06T10:00:00Z') })
  }
  if (kind === 'posting_guard') return new PostingGuardRefusal({ code: 'duplicate_post', platform, duplicateOf: 'p_other' })
  const quota: QuotaSnapshot = {
    plan: 'free',
    used: 10,
    limit: 10,
    remaining: 0,
    cycle: { start: new Date('2026-10-15T00:00:00Z'), end: new Date('2026-11-15T00:00:00Z') },
  } as QuotaSnapshot
  return new PostQuotaExceededError(quota, postId)
}

beforeAll(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'setTimeout', 'setInterval'] })
})
afterAll(() => jest.useRealTimers())

beforeEach(() => {
  jest.clearAllMocks()
  store = load(JSON.parse(JSON.stringify(fixture.store))) as Store
  tasks = { minted: [], cancelled: [] }
  currentCase = undefined
  ;(commitPost as jest.Mock).mockImplementation(
    async (input: { postId: string; ownerId: string; workspaceId: string; toStatus: string; deliverAt: Date }) => {
      const post = store.posts[input.postId]
      if (currentCase?.commit) throw refusalFor(currentCase.commit, String(post.platform), input.postId)
      apply(
        post,
        {
          status: input.toStatus,
          scheduledFor: input.deliverAt,
          workspaceId: input.workspaceId,
          ownerId: input.ownerId,
          updatedAt: new Date(),
        },
        true
      )
      return { postId: input.postId, quota: {} }
    }
  )
  ;(listPinterestBoards as jest.Mock).mockImplementation(async (token: string) =>
    (store.pinterestBoards[token] ?? []).map((b) => ({ ...b, description: '' }))
  )
  ;(createPinterestBoard as jest.Mock).mockImplementation(async (_token: string, { name }: { name: string }) => {
    const answer = store.boardCreate[name]
    if (answer.board) return { ...answer.board, description: '' }
    throw new PinterestBoardCreateError(answer.status!, JSON.stringify({ message: answer.message }))
  })
})

const call = (workspaceId: string, body: unknown) =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body } as any,
    { params: Promise.resolve({ workspaceId }) }
  )

async function run(c: Case) {
  currentCase = c
  const res = await call(WID, c.request)
  const postId = c.request!.postId as string
  return { status: res.status, body: (await res.json()) as Doc, post: dump(store.posts[postId]) as Doc }
}

describe('update-post contract fixture', () => {
  const write = process.env.UPDATE_CONTRACT_WRITE === '1'

  afterAll(() => {
    if (write) writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`)
  })

  it.each(fixture.cases.filter((c) => c.request).map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const actual = await run(c)
    if (write) c.expected = actual
    expect(actual).toEqual(c.expected)
  })
})

describe('POST /api/internal/workspace/[workspaceId]/update-post', () => {
  const byName = Object.fromEntries(fixture.cases.map((c) => [c.name, c]))
  const answer = (name: string) => byName[name].expected!

  it('is 401 without an OIDC token, and writes nothing', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    const before = JSON.stringify(dump(store.posts))
    const res = await call(WID, byName.x_text.request)
    expect(res.status).toBe(401)
    expect(JSON.stringify(dump(store.posts))).toBe(before)
  })

  it('is 403 when the actor is not in the workspace', async () => {
    const res = await call('ws2', byName.x_text.request)
    expect(res.status).toBe(403)
  })

  it.each([
    ['no actor', { postId: 'p_x_draft' }],
    ['no post', { actorId: 'u1' }],
    ['text not a string', { actorId: 'u1', postId: 'p_x_draft', text: 3 }],
    ['hashtags not strings', { actorId: 'u1', postId: 'p_x_draft', hashtags: [1] }],
    ['an unknown status', { actorId: 'u1', postId: 'p_x_draft', status: 'published' }],
    ['scheduled with no time', { actorId: 'u1', postId: 'p_x_draft', status: 'scheduled' }],
  ])('refuses %s with invalid_arguments', async (_label, payload) => {
    const res = await call(WID, payload)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_arguments')
  })

  it("a post from another workspace is 'Post not found.'", async () => {
    store.posts.p_x_draft.workspaceId = 'ws2'
    const res = await call(WID, byName.x_text.request)
    expect(await res.json()).toEqual({ refused: { error: 'Post not found.' } })
  })

  it('sets text and hashtags without touching media or settings', () => {
    const { post } = answer('x_text_hashtags')
    expect(post.content).toEqual({ text: 'New text\n\n#ai #build', hashtags: [], mediaUrls: [] })
    expect(answer('pin_board_valid').post.platformMetadata).toEqual({ acc_pin: { pinTitle: 'Pin', boardId: 'b2' } })
  })

  it('a null setting is removed, not stored', () => {
    expect(answer('yt_options_reset_title').post.platformMetadata).toEqual({ acc_yt: { privacyStatus: 'public' } })
  })

  it('a text edit of a post live on X is refused: X has no edit for apps', () => {
    expect(answer('failed_post_live_on_its_platform').body).toEqual({
      refused: expect.objectContaining({ error: 'edit_not_supported_on_platform', postId: 'p_failed_live' }),
    })
  })

  it('a reschedule replaces the task, new before old, and re-runs the commit', async () => {
    await run(byName.reschedule)
    expect(commitPost).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p_x_sched', surface: 'mcp_update', ownerId: 'u1' }))
    expect(tasks).toEqual({ minted: ['p_x_sched'], cancelled: ['tasks/old'] })
    expect(captureServer).toHaveBeenCalledWith('u1', EVENTS.POST_SCHEDULED, expect.objectContaining({ post_id: 'p_x_sched' }))
  })

  it('moving a scheduled post to draft cancels its task', async () => {
    await run(byName.unschedule)
    expect(tasks).toEqual({ minted: [], cancelled: ['tasks/old'] })
    expect(answer('unschedule').post).toMatchObject({ status: 'draft', content: { text: 'Back to the drawing board' } })
    expect(answer('unschedule').post).not.toHaveProperty('cloudTaskName')
  })

  it('an edit that breaks a scheduled post is refused, and the post keeps its copy', async () => {
    // Without a status or a time this edit commits nothing, but the post is
    // already scheduled: saved, it would only fail at its time.
    const before = dump(store.posts.p_x_sched)
    const res = await call(WID, { actorId: 'u1', postId: 'p_x_sched', text: 'x'.repeat(400) })
    expect(await res.json()).toMatchObject({ refused: { error: 'over_character_limit' } })
    expect(dump(store.posts.p_x_sched)).toEqual(before)
    expect(tasks).toEqual({ minted: [], cancelled: [] })
  })

  it('a text edit that repeats another post is refused as duplicate_post, the post unchanged and still scheduled', async () => {
    // The edit keeps its time and task, so it never reaches commitPost: the
    // engine checks the new text itself (2026-11-19).
    ;(assertNotDuplicate as jest.Mock).mockRejectedValueOnce(
      new PostingGuardRefusal({ code: 'duplicate_post', platform: 'x', duplicateOf: 'p_other' }),
    )
    const before = dump(store.posts.p_x_sched)
    const res = await call(WID, { actorId: 'u1', postId: 'p_x_sched', text: 'Same words as another post on the account' })
    expect(await res.json()).toMatchObject({
      refused: { error: 'duplicate_post', duplicateOf: 'p_other', retryable: false, postId: 'p_x_sched' },
    })
    expect(assertNotDuplicate).toHaveBeenCalledWith(expect.objectContaining({ postId: 'p_x_sched', platform: 'x', text: 'Same words as another post on the account' }))
    expect(dump(store.posts.p_x_sched)).toEqual(before)
    expect(store.posts.p_x_sched.status).toBe('scheduled')
    expect(tasks).toEqual({ minted: [], cancelled: [] })
  })

  it('the dispatch guards refuse before anything is written', async () => {
    const before = dump(store.posts.p_x_draft)
    const { body, post } = await run(byName.schedule_over_limit)
    expect(body).toMatchObject({ refused: { error: 'over_character_limit' }, guard: true })
    expect(post).toEqual(before)
    expect(commitPost).not.toHaveBeenCalled()
  })

  it('a schedule refused by the daily cap keeps the edit and the old schedule', () => {
    const { body, post } = answer('schedule_daily_cap')
    expect(body.refused).toMatchObject({ error: 'daily_cap_reached', postId: 'p_li_draft' })
    expect(post).toMatchObject({ status: 'draft', content: { text: 'Saved anyway' } })
  })

  it('a failed task mint is a 500 the tool relays, with the post put back', async () => {
    ;(CloudTasksService.schedulePost as jest.Mock).mockRejectedValueOnce(new Error('PERMISSION_DENIED'))
    currentCase = byName.schedule_draft
    const res = await call(WID, byName.schedule_draft.request)
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: 'Updated other fields but failed to reschedule: Failed to schedule post' })
    expect(store.posts.p_x_draft.status).toBe('draft')
    expect(reportServerError).toHaveBeenCalledWith(expect.any(Error), 'api.internal.update_post_schedule', { workspaceId: WID })
  })

  it('creates a newBoardName board once, and only after the settings passed', async () => {
    await run(byName.pin_new_board)
    expect(createPinterestBoard).toHaveBeenCalledTimes(1)
    expect(answer('pin_new_board').post.platformMetadata).toEqual({ acc_pin: { pinTitle: 'Launch pin', boardId: 'b_new' } })
    ;(createPinterestBoard as jest.Mock).mockClear()
    await run(byName.pin_new_board_and_board_id)
    expect(createPinterestBoard).not.toHaveBeenCalled()
  })

  it('scheduling first checks the account it goes out on, and refuses with the guard flag before writing', async () => {
    store.accounts.acc_stale = { ...store.accounts.acc_stale, tokenHealthStatus: 'expired' }
    process.env.MCP_CONNECT_SECRET = 'test-secret'
    const before = JSON.stringify(dump(store.posts.p_stale_draft))
    const res = await call(WID, { actorId: 'u1', postId: 'p_stale_draft', status: 'scheduled', scheduledFor: '2026-11-05T10:00:00Z' })
    const body = (await res.json()) as { refused: Doc; guard?: boolean }
    expect(body.guard).toBe(true)
    expect(body.refused).toMatchObject({ error: 'account_needs_reconnect', postId: 'p_stale_draft' })
    expect((body.refused.issues as Doc[])[0]).toMatchObject({ issue: 'needs_reconnect', accountId: 'acc_stale' })
    expect(JSON.stringify(dump(store.posts.p_stale_draft))).toBe(before)
    expect(CloudTasksService.schedulePost).not.toHaveBeenCalled()
  })

  it('every refusal code the route answers is one the agent expects', () => {
    const source = readFileSync(join(process.cwd(), 'agent-service/app/analytics/mcp_results.py'), 'utf8')
    const codes = new Set<string>()
    for (const c of fixture.cases) {
      const refused = c.expected?.body.refused as Doc | undefined
      const code = refused?.error
      if (typeof code === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(code)) codes.add(code)
    }
    expect(codes.size).toBeGreaterThan(8)
    for (const code of Array.from(codes)) expect([code, source.includes(`"${code}"`)]).toEqual([code, true])
  })
})
