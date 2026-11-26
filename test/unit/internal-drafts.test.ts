/**
 * The internal `drafts` route: MCP `create_post` (with `variants` or `posts`),
 * written by `createPosts`.
 *
 * The cases in `test/fixtures/drafts-contract.json` carry the request the
 * agent sends for each tool call (recorded by its pytest). They run through
 * the route against an in-memory Firestore, and the response, the documents
 * written and the `post_created` events must equal the committed `expected`.
 * The agent's pytest (`tests/mcp/test_draft_writes_via_next.py`) feeds those
 * responses to the tools with the switch on and runs the same store through
 * the old Python with it off: both must give the same tool result, bar the
 * bugs a case names. So this file pins the TS, and that one pins it to the
 * Python.
 *
 * `DRAFTS_CONTRACT_WRITE=1 npx jest internal-drafts` rewrites `expected`.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Store {
  workspaces: Record<string, Doc>
  accounts: Record<string, Doc>
  media: Doc[]
  pinterestBoards: Record<string, Array<{ id: string; name: string }> | 'auth'>
  linkedinCompanies: Record<string, Doc>
  health: Record<string, Doc[]>
}
interface Case {
  name: string
  tool: string
  request?: Doc
  expected?: { status: number; body: unknown; writes: Doc[]; postCreated: Doc[] }
}

// The links inside the route's notices (`mediaRequired.mediaUrl`,
// `settingsRequired.settingsUrl`) use APP_URL; the agent builds the top-level
// ones from NEXTJS_PUBLIC_URL. Terraform gives both the same host per env
// (`app_url` / `NEXTJS_PUBLIC_URL`), and the agent's default is this one.
process.env.APP_URL = 'https://antwork.io'

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/drafts-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  workspaceId: string
  store: Store
  cases: Case[]
}

// ---------------------------------------------------------------------------
// In-memory Firestore: the calls the route, createPosts, getMediaTypesByUrl and
// isWorkspaceMember make, nothing more.
// ---------------------------------------------------------------------------

let store: Store
let posts: Map<string, Doc>
let created: Doc[]
let failCreates: boolean
/** The account's recent posts the duplicate check reads; null: the posts query fails, as before it ran here. */
let recentPosts: Doc[] | null

function makeQuery(rows: Doc[], filters: Array<[string, string, unknown]>) {
  return {
    where: (field: string, op: string, value: unknown) => makeQuery(rows, [...filters, [field, op, value]]),
    // The recent-posts window (`scheduledFor` range, order, limit) is not modelled.
    orderBy: () => makeQuery(rows, filters),
    limit: () => makeQuery(rows, filters),
    get: async () => ({
      docs: rows
        .filter((d) =>
          filters.every(([f, op, v]) => (op === 'in' ? (v as unknown[]).includes(d[f]) : op === '==' ? d[f] === v : true))
        )
        .map((d) => ({ id: d.id, data: () => d })),
    }),
  }
}

const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({
      __collection: name,
      id,
      get: async () => {
        if (name === 'workspaces') return { exists: id in store.workspaces, data: () => store.workspaces[id] }
        if (name === 'posts') return { exists: posts.has(id), data: () => posts.get(id) }
        throw new Error(`unexpected get on ${name}`)
      },
      create: async (data: Doc) => {
        if (name !== 'posts') throw new Error(`unexpected create on ${name}`)
        if (failCreates) throw new Error('DEADLINE_EXCEEDED')
        if (posts.has(id)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 })
        posts.set(id, data)
        created.push(JSON.parse(JSON.stringify(data)))
      },
    }),
    where: (f: string, op: string, v: unknown) => {
      if (name === 'posts' && recentPosts) return makeQuery(recentPosts, [[f, op, v]])
      if (name !== 'media') throw new Error(`unexpected query on ${name}`)
      return makeQuery(store.media, [[f, op, v]])
    },
    add: async () => {
      throw new Error('MCP drafts are written with create(), never add()')
    },
  }),
  getAll: async (...refs: Array<{ __collection: string; id: string }>) =>
    refs.map((ref) => {
      if (ref.__collection !== 'social_accounts') throw new Error('unexpected getAll')
      const data = store.accounts[ref.id]
      return { id: ref.id, exists: !!data, data: () => data }
    }),
}

// create-posts.ts reads the db at import, before `db` above exists: delegate.
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => db.collection(name),
    getAll: (...refs: Array<{ __collection: string; id: string }>) => db.getAll(...refs),
  })),
  // similar-posts.ts reads through `adminDb`.
  adminDb: { collection: (name: string) => db.collection(name) },
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: () => ({ __timestamp: 'now' }),
    fromDate: (d: Date) => ({ __timestamp: d.toISOString() }),
    fromMillis: (ms: number) => ({ __timestamp: new Date(ms).toISOString() }),
  },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: { schedulePost: jest.fn() } }))
jest.mock('@/lib/posts/commit-post', () => ({ commitPost: jest.fn(), PostQuotaExceededError: class extends Error {} }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => 'tok') }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/boards', () => {
  const actual = jest.requireActual('@/lib/platforms/pinterest/boards')
  return { ...actual, listPinterestBoards: jest.fn() }
})
jest.mock('@/lib/posts/daily-cap', () => ({
  ...jest.requireActual('@/lib/posts/daily-cap'),
  proposedTimeConflict: jest.fn(async () => null),
}))
jest.mock('@/lib/platforms/linkedin/companies', () => ({ findLinkedInCompany: jest.fn() }))
// Owners asked for youtube.force-ssl (the allow-listed accounts); nobody by default.
const mockForceSslOwners = new Set<string>()
jest.mock('@/lib/socials/youtube-scopes', () => ({
  ...jest.requireActual('@/lib/socials/youtube-scopes'),
  youtubeForceSslRequestedFor: (id: string | null | undefined) => !!id && mockForceSslOwners.has(id),
}))

// The soft warning beside each new draft answers from the store's `health`;
// the check itself is held to the agent's in account-guard.test.ts.
jest.mock('@/lib/posts/account-guard', () => {
  const actual = jest.requireActual('@/lib/posts/account-guard')
  return {
    ...actual,
    draftAccountWarnings: jest.fn(async (_wid: string, ids: string[]) =>
      Object.fromEntries([...new Set(ids)].map((id) => [id, actual.draftWarnings(JSON.parse(JSON.stringify(store.health[id] ?? [])))])),
    ),
  }
})

import { POST } from '@/app/api/internal/workspace/[workspaceId]/drafts/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { captureServer } from '@/lib/server-analytics'
import { serverErrorResponse } from '@/lib/api-error'
import { EVENTS } from '@/lib/events'
import { listPinterestBoards, PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards'
import { findLinkedInCompany } from '@/lib/platforms/linkedin/companies'
import { proposedTimeConflict } from '@/lib/posts/daily-cap'

const capture = captureServer as jest.Mock
const WID = fixture.workspaceId

beforeEach(() => {
  jest.clearAllMocks()
  store = JSON.parse(JSON.stringify(fixture.store)) as Store
  posts = new Map()
  created = []
  failCreates = false
  recentPosts = null
  ;(findLinkedInCompany as jest.Mock).mockImplementation(async (_account: unknown, ref: string) => {
    const answer = store.linkedinCompanies[ref] ?? {
      status: 404,
      error: 'linkedin_company_not_found',
      message: 'LinkedIn has no Page at that address.',
    }
    return 'company' in answer ? { ok: true, company: answer.company } : { ok: false, ...answer }
  })
})

// Boards are per account; the account reaches listPinterestBoards only through
// its token, so ensureValidToken hands over the account id as the token.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const tokenUtils = require('@/lib/platforms/common/token-utils') as { ensureValidToken: jest.Mock }
beforeEach(() => {
  tokenUtils.ensureValidToken.mockImplementation(async (account: { id: string }) => account.id)
  ;(listPinterestBoards as jest.Mock).mockImplementation(async (accountId: string) => {
    const boards = store.pinterestBoards[accountId]
    if (boards === 'auth') throw new PinterestBoardsLookupError(401, '{}')
    return (boards ?? []).map((b) => ({ ...b, description: '' }))
  })
})

const call = (workspaceId: string, body: unknown) =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body } as any,
    { params: Promise.resolve({ workspaceId }) }
  )

const postCreated = () =>
  capture.mock.calls
    .filter((c) => c[1] === EVENTS.POST_CREATED)
    .map((c) => {
      const { post_id: _omit, ...props } = c[2] as Doc
      void _omit
      return props
    })

describe('drafts contract fixture', () => {
  const write = process.env.DRAFTS_CONTRACT_WRITE === '1'

  afterAll(() => {
    if (write) writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`)
  })

  it.each(fixture.cases.filter((c) => c.request).map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const res = await call(WID, c.request)
    // A draft with no proposed time is dated "now", which no fixture can hold.
    const writes = c.request!.scheduledFor ? created : created.map((w) => ({ ...w, scheduledFor: 'now' }))
    const actual = { status: res.status, body: await res.json(), writes, postCreated: postCreated() }
    if (write) c.expected = actual
    expect(actual).toEqual(c.expected)
  })
})

describe('POST /api/internal/workspace/[workspaceId]/drafts', () => {
  const byName = Object.fromEntries(fixture.cases.map((c) => [c.name, c]))
  const request = (name: string) => JSON.parse(JSON.stringify(byName[name].request)) as Doc
  const body = (name: string) => byName[name].expected!.body as { createdCount: number; campaignId?: string; posts: Doc[] }

  it('is 401 without an OIDC token, and writes nothing', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    const res = await call(WID, request('post_x'))
    expect(res.status).toBe(401)
    expect(created).toEqual([])
  })

  it('is 403 when the owner is not in the workspace', async () => {
    const res = await call('ws2', request('post_x'))
    expect(res.status).toBe(403)
    expect(created).toEqual([])
  })

  it.each([
    ['no owner', { requestId: 'r', drafts: [{ accountId: 'acc_x', text: 'a' }] }],
    ['no request id', { ownerId: 'u1', drafts: [{ accountId: 'acc_x', text: 'a' }] }],
    ['no drafts', { ownerId: 'u1', requestId: 'r', drafts: [] }],
    ['a draft without text', { ownerId: 'u1', requestId: 'r', drafts: [{ accountId: 'acc_x' }] }],
    ['hashtags not strings', { ownerId: 'u1', requestId: 'r', drafts: [{ accountId: 'acc_x', text: 'a', hashtags: [1] }] }],
    ['media not a list', { ownerId: 'u1', requestId: 'r', mediaUrls: 'x', drafts: [{ accountId: 'acc_x', text: 'a' }] }],
    ['a bad time', { ownerId: 'u1', requestId: 'r', scheduledFor: 'soon', drafts: [{ accountId: 'acc_x', text: 'a' }] }],
  ])('refuses %s with invalid_arguments', async (_label, payload) => {
    const res = await call(WID, payload)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_arguments')
  })

  it('refuses more than 25 drafts with too_many_posts', async () => {
    const drafts = Array.from({ length: 26 }, () => ({ accountId: 'acc_x', text: 'a' }))
    const res = await call(WID, { ownerId: 'u1', requestId: 'r', drafts })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'too_many_posts',
      message: 'One call drafts at most 25 posts. Send the rest in another call.',
    })
  })

  it('refuses media outside the library before writing anything', () => {
    const { status, body: refusal, writes } = byName.campaign_media_not_in_library.expected!
    expect(status).toBe(400)
    expect(refusal).toMatchObject({ error: 'media_not_in_library', notInLibrary: ['https://elsewhere.example.com/a.jpg'] })
    expect(writes).toEqual([])
  })

  it('a draft fails alone: the rest of the campaign is written', () => {
    const rows = body('campaign_mixed').posts
    expect(rows.map((r) => [r.accountId, r.status])).toEqual([
      ['acc_x', 'created'],
      ['acc_ig', 'created'],
      ['acc_tt', 'created'],
      ['acc_nope', 'rejected'],
      ['acc_pin', 'created'],
    ])
    expect(body('campaign_mixed').createdCount).toBe(4)
  })

  it('variants on one account are separate drafts in one campaign', () => {
    const { posts: rows, campaignId } = body('post_variants')
    expect(rows.map((r) => [r.accountId, r.text])).toEqual([
      ['acc_li', 'Version A\n\n#ai'],
      ['acc_li', 'Version B\n\n#ai'],
      ['acc_li', 'Version C\n\n#ai'],
    ])
    expect(new Set(rows.map((r) => r.postId)).size).toBe(3)
    expect(byName.post_variants.expected!.writes.map((w) => w.campaignId)).toEqual([campaignId, campaignId, campaignId])
  })

  it('a refused first version writes no variants', () => {
    const { body: answer, writes } = byName.post_variants_first_refused.expected!
    expect(answer).toMatchObject({ createdCount: 0, posts: [{ status: 'rejected', error: 'linkedin_company_not_in_text' }] })
    expect(writes).toEqual([])
  })

  it('writes a campaign of 10 in one call, in order, one Pinterest lookup per account', () => {
    const rows = body('campaign_ten').posts
    expect(rows).toHaveLength(10)
    expect(rows.every((r) => r.status === 'created')).toBe(true)
    expect(body('campaign_ten').campaignId).toBe('camp-joined0001')
    expect(byName.campaign_ten.expected!.postCreated).toHaveLength(10)
  })

  it('looks a Pinterest account’s boards up once, however many drafts it has', async () => {
    await call(WID, request('campaign_pin_boards'))
    const lookups = (listPinterestBoards as jest.Mock).mock.calls.map((c) => c[0])
    expect(lookups.sort()).toEqual(['acc_pin', 'acc_pin_used'])
  })

  it('a retried request returns the drafts it wrote, writes nothing and counts nothing again', async () => {
    const first = await (await call(WID, request('campaign_ten'))).json()
    expect(created).toHaveLength(10)
    expect(postCreated()).toHaveLength(10)

    const again = await (await call(WID, request('campaign_ten'))).json()
    expect(again).toEqual(first)
    expect(created).toHaveLength(10)
    expect(postCreated()).toHaveLength(10)

    // Another request id is another set of drafts.
    await call(WID, { ...request('campaign_ten'), requestId: 'another' })
    expect(created).toHaveLength(20)
  })

  it('fires post_created once per draft, as the agent did, on the mcp surface', async () => {
    await call(WID, request('post_scheduled'))
    const calls = capture.mock.calls.filter((c) => c[1] === EVENTS.POST_CREATED)
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe('u1')
    expect(calls[0][2]).toEqual({
      via: 'mcp',
      platform: 'x',
      workspace_id: WID,
      post_id: (body('post_scheduled').posts[0] as Doc).postId,
      status: 'draft',
      scheduled: false,
      has_proposed_time: true,
      char_count: 'Proposed time'.length,
      has_campaign: true,
    })
    expect(calls[0][4]).toEqual({ surface: 'mcp' })
  })

  // prd 2026-11-01: drafts do not count against the cap, so an agent learnt
  // about a full day only at schedule_post, and re-created the post each time.
  it('names a proposed time the daily cap would refuse beside the saved draft, and checks only proposed times', async () => {
    const conflict = { code: 'daily_cap_reached', message: 'full', nextFreeAt: '2026-11-02T10:00:00.000Z' }
    const spy = (proposedTimeConflict as jest.Mock).mockResolvedValueOnce(conflict)
    {
      const res = await (await call(WID, request('post_scheduled'))).json()
      expect(res.posts[0].status).toBe('created')
      expect(res.posts[0].proposedTimeConflict).toEqual(conflict)
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'u1', workspaceId: WID, platform: 'x' }))

      spy.mockClear()
      const { scheduledFor: _drop, ...untimed } = request('post_scheduled')
      void _drop
      const plain = await (await call(WID, { ...untimed, requestId: 'untimed' })).json()
      expect(plain.posts[0].proposedTimeConflict).toBeUndefined()
      expect(spy).not.toHaveBeenCalled()
    }
  })

  it('an unexpected failure is a 500 through serverErrorResponse, with no ids in its scope', async () => {
    failCreates = true
    const res = await call(WID, request('post_x'))
    expect(res.status).toBe(500)
    expect((serverErrorResponse as jest.Mock).mock.calls[0][1]).toBe('api.internal.create_drafts')
  })

  it('every refusal code it can answer with is one the agent classifies as expected', () => {
    const source = readFileSync(join(process.cwd(), 'agent-service/app/analytics/mcp_results.py'), 'utf8')
    const codes = new Set<string>()
    for (const c of fixture.cases) {
      const answer = c.expected?.body as { error?: unknown; posts?: Doc[] } | undefined
      if (typeof answer?.error === 'string') codes.add(answer.error)
      for (const row of answer?.posts ?? []) {
        if (typeof row.error === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(row.error)) codes.add(row.error)
      }
    }
    expect(codes.size).toBeGreaterThan(5)
    for (const code of [...codes, 'invalid_arguments', 'too_many_posts']) {
      expect(source).toContain(`"${code}"`)
    }
  })
})

describe('an identical unsent post is answered, not written again', () => {
  const existing = (id: string, accountId: string, text: string, extra: Doc = {}) => ({
    id,
    accountId,
    workspaceId: WID,
    status: 'draft',
    content: { text, ...((extra.content as Doc) ?? {}) },
    scheduledFor: { toDate: () => new Date('2026-11-10T09:00:00.000Z') },
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'content')),
  })
  const draft = (drafts: Doc[], more: Doc = {}) => ({ ownerId: 'u1', requestId: 'dup-1', drafts, ...more })

  it('answers the draft the account already has: same text after trim, spaces and case', async () => {
    recentPosts = [existing('old1', 'acc_x', 'Shipping the new composer today.')]
    const res = await call(WID, draft([{ accountId: 'acc_x', text: '  shipping the NEW   composer today. ' }], { firstMustSucceed: true }))
    const answer = await res.json()
    expect(answer.createdCount).toBe(0)
    expect(answer.posts).toEqual([
      expect.objectContaining({
        status: 'duplicate',
        postId: 'old1',
        duplicateOf: 'old1',
        existingStatus: 'draft',
        existingAt: '2026-11-10T09:00:00.000Z',
        accountId: 'acc_x',
      }),
    ])
    expect(created).toEqual([])
    expect(postCreated()).toEqual([])
  })

  it('writes it anyway with allowDuplicate', async () => {
    recentPosts = [existing('old1', 'acc_x', 'Shipping the new composer today.')]
    const answer = await (await call(WID, draft([{ accountId: 'acc_x', text: 'Shipping the new composer today.' }], { allowDuplicate: true }))).json()
    expect(answer.posts[0].status).toBe('created')
    expect(created).toHaveLength(1)
  })

  it('is not fuzzy, and a published post, another account or other media do not count', async () => {
    recentPosts = [
      existing('pub', 'acc_x', 'Shipping the new composer today.', { status: 'published' }),
      existing('other', 'acc_li', 'Shipping the new composer today.'),
      existing('withmedia', 'acc_x', 'Shipping the new composer today.', { content: { mediaUrls: ['https://x/a.jpg'] } }),
      existing('near', 'acc_x', 'Shipping the new composer today!'),
    ]
    const answer = await (await call(WID, draft([{ accountId: 'acc_x', text: 'Shipping the new composer today.' }]))).json()
    expect(answer.posts[0].status).toBe('created')
    expect(created).toHaveLength(1)
    // Still told it reads like recent ones, from the same read.
    expect(answer.posts[0].similarRecent.map((p: Doc) => p.postId)).toEqual(expect.arrayContaining(['pub', 'near']))
  })

  it('a duplicate first version writes none of the versions', async () => {
    recentPosts = [existing('old1', 'acc_li', 'Version A')]
    const answer = await (
      await call(WID, draft([{ accountId: 'acc_li', text: 'Version A' }, { accountId: 'acc_li', text: 'Version B' }], { firstMustSucceed: true }))
    ).json()
    expect(answer.createdCount).toBe(0)
    expect(answer.posts).toHaveLength(1)
    expect(answer.posts[0]).toMatchObject({ status: 'duplicate', duplicateOf: 'old1' })
    expect(created).toEqual([])
  })

  it('in a set, the duplicate entry is answered and the others are written', async () => {
    recentPosts = [existing('old1', 'acc_x', 'Short for X')]
    const answer = await (
      await call(WID, draft([{ accountId: 'acc_x', text: 'Short for X' }, { accountId: 'acc_li', text: 'Longer for LinkedIn' }]))
    ).json()
    expect(answer.posts.map((r: Doc) => [r.accountId, r.status])).toEqual([
      ['acc_x', 'duplicate'],
      ['acc_li', 'created'],
    ])
    expect(answer.createdCount).toBe(1)
    expect(created).toHaveLength(1)
  })

  it('a retried request still finds its own drafts, not a duplicate of them', async () => {
    recentPosts = []
    const req = draft([{ accountId: 'acc_x', text: 'Shipping the new composer today.' }])
    const first = await (await call(WID, req)).json()
    recentPosts = [...posts.entries()].map(([id, d]) => ({ ...d, id, scheduledFor: { toDate: () => new Date() } }))
    const again = await (await call(WID, req)).json()
    expect(again.posts[0]).toMatchObject({ status: 'created', postId: first.posts[0].postId })
    expect(created).toHaveLength(1)
  })
})

describe('a YouTube playlist or captions the upload will go out without (#3460)', () => {
  const youtubeDraft = (platformOptions: Doc) => ({
    ownerId: 'u1',
    requestId: `yt-extras-${Object.keys(platformOptions).join('-')}`,
    drafts: [{ accountId: 'acc_yt', text: 'Episode 3 of the build series.', platformOptions }],
  })
  const captions = [{ language: 'en', srt: '1\n00:00:00,000 --> 00:00:02,000\nHello\n' }]

  afterEach(() => mockForceSslOwners.clear())

  it('a draft with a playlist and captions, on a channel without the permission, says so and is still written', async () => {
    const answer = await (await call(WID, youtubeDraft({ playlist: 'Build series', captions }))).json()
    expect(answer.posts[0]).toMatchObject({ status: 'created', youtubeExtrasSkipped: ['playlist', 'captions'] })
    expect(answer.posts[0].youtubeExtrasNote).toMatch(/without its playlist and caption tracks/)
    expect(answer.posts[0].youtubeExtrasNote).toMatch(/YouTube Studio: Content, the video/)
    expect(created).toHaveLength(1)
  })

  it('names only what is set', async () => {
    const answer = await (await call(WID, youtubeDraft({ playlist: 'Build series' }))).json()
    expect(answer.posts[0].youtubeExtrasSkipped).toEqual(['playlist'])
    expect(answer.posts[0].youtubeExtrasNote).toMatch(/without its playlist:/)
  })

  it('with the permission, the draft carries no warning', async () => {
    mockForceSslOwners.add('u1')
    const answer = await (await call(WID, youtubeDraft({ playlist: 'Build series', captions }))).json()
    expect(answer.posts[0].status).toBe('created')
    expect(answer.posts[0]).not.toHaveProperty('youtubeExtrasNote')
    expect(answer.posts[0]).not.toHaveProperty('youtubeExtrasSkipped')
  })
})
