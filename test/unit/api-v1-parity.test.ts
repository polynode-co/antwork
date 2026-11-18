/**
 * MCP and the public API refuse and flag the same posts.
 *
 * Each case runs through the agent's internal `drafts` route (what MCP
 * `create_post` (one draft or `posts`) call once the agent's switch is on) and
 * through `POST /api/v1/posts` in its `posts[]` form, against the same
 * in-memory Firestore (`drafts-contract.json`'s store, the one the drafts
 * contract test pins to the Python). For every post:
 *
 * - both create it, or both refuse it with the same public code: the drafts
 *   route's refusal mapped through `refusal-codes.ts` equals the API's
 *   `reason`;
 * - a created post's readiness agrees: character count and limit, over the
 *   limit, media required, settings required, and the publish blocker the
 *   drafts route's notices imply.
 *
 * Once MCP's writes go through the internal routes, this is MCP equals API by
 * construction. Add a case here with every new refusal or readiness flag.
 */

import { readFileSync } from 'fs'
import { join } from 'path'

type Doc = Record<string, unknown>
interface Store {
  workspaces: Record<string, Doc>
  accounts: Record<string, Doc>
  media: Doc[]
  pinterestBoards: Record<string, Array<{ id: string; name: string }> | 'auth'>
  linkedinCompanies: Record<string, Doc>
}

process.env.APP_URL = 'https://antwork.io'

const fixture = JSON.parse(readFileSync(join(process.cwd(), 'test/fixtures/drafts-contract.json'), 'utf8')) as {
  workspaceId: string
  store: Store
}
const WID = fixture.workspaceId
const OWNER = 'u1'

// ---------------------------------------------------------------------------
// In-memory Firestore: what both routes, createPosts and the draft helpers call.
// ---------------------------------------------------------------------------

let store: Store
let posts: Map<string, Doc>
let nextId = 0

function makeQuery(rows: Doc[], filters: Array<[string, string, unknown]>): Record<string, unknown> {
  return {
    where: (field: string, op: string, value: unknown) => makeQuery(rows, [...filters, [field, op, value]]),
    limit: () => makeQuery(rows, filters),
    get: async () => ({
      docs: rows
        .filter((d) => filters.every(([f, op, v]) => (op === 'in' ? (v as unknown[]).includes(d[f]) : d[f] === v)))
        .map((d) => ({ id: d.id, data: () => d })),
    }),
  }
}

const DELETE = { __delete: true }

/** A deep copy that keeps timestamps (anything with `toDate`) as they are. */
function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map(clone) as T
  if (value && typeof value === 'object') {
    if (typeof (value as { toDate?: unknown }).toDate === 'function') return value
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clone(v)])) as T
  }
  return value
}

/** Firestore's `update`: dotted paths into nested maps, `FieldValue.delete()` removes. */
function applyUpdate(doc: Doc, fields: Doc) {
  for (const [path, value] of Object.entries(fields)) {
    const parts = path.split('.')
    const leaf = parts.pop()!
    let node = doc
    for (const part of parts) node = (node[part] ??= {}) as Doc
    if (value === DELETE) delete node[leaf]
    else node[leaf] = value
  }
}

const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({
      __collection: name,
      id,
      get: async () => {
        if (name === 'workspaces') return { exists: id in store.workspaces, data: () => store.workspaces[id] }
        if (name === 'posts') {
          // A copy, as Firestore hands one back: later writes must not reach it.
          const doc = posts.get(id)
          const ref = db.collection('posts').doc(id)
          return { id, ref, exists: !!doc, data: () => (doc ? clone(doc) : undefined) }
        }
        if (name === 'social_accounts') {
          const data = store.accounts[id]
          return { id, exists: !!data, data: () => data }
        }
        throw new Error(`unexpected get on ${name}`)
      },
      create: async (data: Doc) => {
        if (posts.has(id)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 })
        posts.set(id, data)
      },
      update: async (fields: Doc) => {
        if (name !== 'posts' || !posts.has(id)) throw new Error(`unexpected update on ${name}/${id}`)
        applyUpdate(posts.get(id)!, fields)
      },
    }),
    where: (f: string, op: string, v: unknown) => {
      if (name === 'posts') return makeQuery([...posts.entries()].map(([id, d]) => ({ ...d, id })), [[f, op, v]])
      if (name !== 'media') throw new Error(`unexpected query on ${name}`)
      return makeQuery(store.media, [[f, op, v]])
    },
    add: async (data: Doc) => {
      const id = `api-post-${++nextId}`
      posts.set(id, data)
      return { id }
    },
  }),
  getAll: async (...refs: Array<{ __collection: string; id: string }>) =>
    refs.map((ref) => {
      if (ref.__collection !== 'social_accounts') throw new Error('unexpected getAll')
      const data = store.accounts[ref.id]
      return { id: ref.id, exists: !!data, data: () => data }
    }),
}

// The actor check (`internalActorRefusal`) has its own suite, internal-actor.test.ts.
// These tests are about Free's window: the owner's plan schedules up to 30 days ahead.
jest.mock('@/lib/billing/analytics-access', () => ({
  ...jest.requireActual('@/lib/billing/analytics-access'),
  ownerScheduleAheadDays: jest.fn(async () => 30),
}))
jest.mock('@/lib/mcp/internal-actor', () => ({ internalActorRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => db.collection(name),
    getAll: (...refs: Array<{ __collection: string; id: string }>) => db.getAll(...refs),
  })),
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: () => ({ __timestamp: 'now' }),
    fromDate: (d: Date) => ({ __timestamp: d.toISOString(), toDate: () => d }),
    fromMillis: (m: number) => ({ __timestamp: m }),
  },
  FieldPath: { documentId: () => '__name__' },
  FieldValue: { delete: () => DELETE, serverTimestamp: () => ({ __timestamp: 'server' }) },
}))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId),
  isWorkspaceMember: jest.fn(async (actor: string, wid: string) => actor === 'u1' && wid === 'ws1'),
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'tasks/new'), cancelScheduledPost: jest.fn(async () => true) },
}))
jest.mock('@/lib/posts/commit-post', () => ({ ...jest.requireActual('@/lib/posts/commit-post'), commitPost: jest.fn() }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async (a: { id: string }) => a.id) }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/boards', () => {
  const actual = jest.requireActual('@/lib/platforms/pinterest/boards')
  return { ...actual, listPinterestBoards: jest.fn(), createPinterestBoard: jest.fn() }
})
jest.mock('@/lib/platforms/linkedin/companies', () => ({ findLinkedInCompany: jest.fn() }))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/workspace', () => ({ resolveWorkspace: jest.fn() }))
// TikTok's creator info, as `fetchTikTokCreatorInfo` parses the public creator
// in `tiktok-creator-info.json`: both ways in ask TikTok the same question.
jest.mock('@/lib/platforms/tiktok/creator-info-server', () => ({
  loadTikTokCreatorInfo: jest.fn(async () => ({
    privacyLevelOptions: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'],
    commentDisabled: false,
    duetDisabled: true,
    stitchDisabled: false,
    maxVideoPostDurationSec: 600,
    nickname: 'Antwork',
    avatarUrl: null,
  })),
}))

import { POST as draftsRoute } from '@/app/api/internal/workspace/[workspaceId]/drafts/route'
import { POST as v1Route } from '@/app/api/v1/posts/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { resolveWorkspace } from '@/lib/api-v1/workspace'
import { listPinterestBoards, PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards'
import { findLinkedInCompany } from '@/lib/platforms/linkedin/companies'
import { ENGINE_TO_PUBLIC, publicRefusalCode } from '@/lib/api-v1/refusal-codes'
import { POST as updateRoute } from '@/app/api/internal/workspace/[workspaceId]/update-post/route'
import { PATCH as v1Patch } from '@/app/api/v1/posts/[postId]/route'
import { POST as postMediaRoute } from '@/app/api/internal/workspace/[workspaceId]/post-media/route'
import { PUT as v1PutMedia } from '@/app/api/v1/posts/[postId]/media/route'
import { POST as publishRoute } from '@/app/api/internal/workspace/[workspaceId]/publish-post/route'
import { POST as scheduleRoute } from '@/app/api/internal/workspace/[workspaceId]/schedule-post/route'
import { POST as retryRoute } from '@/app/api/internal/workspace/[workspaceId]/retry-post/route'
import { POST as v1Publish } from '@/app/api/v1/posts/[postId]/publish/route'
import { POST as v1Schedule } from '@/app/api/v1/posts/[postId]/schedule/route'
import { POST as v1PublishCampaign } from '@/app/api/v1/campaigns/[campaignId]/publish/route'
import { commitPost, PostQuotaExceededError } from '@/lib/posts/commit-post'
import { DailyCapRefusal } from '@/lib/posts/daily-cap'
import { PostingGuardRefusal } from '@/lib/posts/posting-guards'
import { createPinterestBoard, PinterestBoardCreateError } from '@/lib/platforms/pinterest/boards'
import type { QuotaSnapshot } from '@/lib/quota-helpers'
import { campaignTikTokSettings } from '@/lib/api-v1/send'

beforeEach(() => {
  jest.clearAllMocks()
  store = JSON.parse(JSON.stringify(fixture.store)) as Store
  posts = new Map()
  ;(authenticateApiV1 as jest.Mock).mockResolvedValue({
    ok: true,
    principal: { keyId: 'k1', ownerId: OWNER, scopes: ['write', 'publish'], environment: 'live' },
    rateLimit: undefined,
  })
  ;(resolveWorkspace as jest.Mock).mockResolvedValue({ ok: true, workspaceId: WID })
  ;(listPinterestBoards as jest.Mock).mockImplementation(async (accountId: string) => {
    const boards = store.pinterestBoards[accountId]
    if (boards === 'auth') throw new PinterestBoardsLookupError(401, '{}')
    return (boards ?? []).map((b) => ({ ...b, description: '' }))
  })
  ;(findLinkedInCompany as jest.Mock).mockImplementation(async (_account: unknown, ref: string) => {
    const answer = store.linkedinCompanies[ref] ?? { status: 404, error: 'linkedin_company_not_found', message: 'No Page.' }
    return 'company' in answer ? { ok: true, company: answer.company } : { ok: false, ...answer }
  })
})

// ---------------------------------------------------------------------------
// One case, both ways in
// ---------------------------------------------------------------------------

/** A post as the MCP tool sends it to the drafts route. */
interface McpDraft {
  accountId: string
  text: string
  hashtags?: string[]
  userTags?: Doc[]
  pinterestBoardId?: string
  platformOptions?: Doc
}

/** The same post in the API's `posts[]` form: the board travels in `options`. */
function asApiEntry(draft: McpDraft, media: string[]): Doc {
  const options = { ...(draft.platformOptions ?? {}), ...(draft.pinterestBoardId ? { boardId: draft.pinterestBoardId } : {}) }
  return {
    accountId: draft.accountId,
    text: draft.text,
    ...(draft.hashtags ? { hashtags: draft.hashtags } : {}),
    ...(draft.userTags ? { userTags: draft.userTags } : {}),
    ...(Object.keys(options).length ? { options } : {}),
    ...(media.length ? { media } : {}),
  }
}

/** What a drafts-route row says would block a publish, in the API's codes. */
function blockerFromDraftRow(row: Doc): string | null {
  if (row.overLimit) return publicRefusalCode('over_character_limit')
  if (row.mediaRequired) return publicRefusalCode('media_required')
  if (row.settingsRequired) return publicRefusalCode('tiktok_privacy_required')
  if (row.platform === 'pinterest' && (row.pinterestBoard as Doc | undefined)?.boardChosen === false) {
    return 'pinterest_board_required'
  }
  return null
}

async function runBoth(drafts: McpDraft[], media: string[] = []) {
  const mcpRes = await draftsRoute(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => ({ ownerId: OWNER, requestId: 'req-1', drafts, mediaUrls: media }) } as any,
    { params: Promise.resolve({ workspaceId: WID }) },
  )
  const mcp = (await mcpRes.json()) as { posts: Doc[]; campaignId?: string }

  const apiRes = await v1Route(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => ({ draft: true, posts: drafts.map((d) => asApiEntry(d, media)) }), headers: new Headers() } as any,
  )
  const api = (await apiRes.json()) as { posts: Doc[]; campaignId: string | null }
  return { mcp, api, apiStatus: apiRes.status }
}

const PHOTO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws1%2Fmedia%2Fphoto.jpg?alt=media&token=t1'

const CASES: Array<{ name: string; drafts: McpDraft[]; media?: string[]; expect: Array<string | { blocker: string | null }> }> = [
  { name: 'X over the limit', drafts: [{ accountId: 'acc_x', text: 'x'.repeat(300) }], expect: [{ blocker: 'text_too_long' }] },
  { name: 'TikTok without video', drafts: [{ accountId: 'acc_tt', text: 'New clip' }], expect: [{ blocker: 'media_required' }] },
  {
    name: 'TikTok options given',
    drafts: [{ accountId: 'acc_tt', text: 'New clip', platformOptions: { privacyLevel: 'SELF_ONLY' } }],
    expect: ['tiktok_settings_need_the_creator'],
  },
  {
    name: 'Pinterest without a board',
    drafts: [{ accountId: 'acc_pin', text: 'Pin it' }],
    media: [PHOTO],
    expect: [{ blocker: 'pinterest_board_required' }],
  },
  {
    name: 'Pinterest with a board it does not have',
    drafts: [{ accountId: 'acc_pin', text: 'Pin it', pinterestBoardId: 'zzz' }],
    media: [PHOTO],
    expect: ['unknown_pinterest_board'],
  },
  {
    name: 'Pinterest with its board',
    drafts: [{ accountId: 'acc_pin', text: 'Pin it', pinterestBoardId: 'b2' }],
    media: [PHOTO],
    expect: [{ blocker: null }],
  },
  {
    name: 'an unknown option',
    drafts: [{ accountId: 'acc_yt', text: 'Video', platformOptions: { resolution: '4k' } }],
    expect: ['invalid_option'],
  },
  {
    name: 'a bad option value',
    drafts: [{ accountId: 'acc_yt', text: 'Video', platformOptions: { privacyStatus: 'friends' } }],
    expect: ['invalid_option'],
  },
  { name: 'an unknown account', drafts: [{ accountId: 'acc_nope', text: 'hi' }], expect: ['account_unresolved'] },
  { name: 'a disconnected account', drafts: [{ accountId: 'acc_off', text: 'hi' }], expect: ['account_unresolved'] },
  {
    name: 'a variant pair',
    drafts: [
      { accountId: 'acc_x', text: 'Version A' },
      { accountId: 'acc_x', text: 'Version B '.repeat(40) },
    ],
    expect: [{ blocker: null }, { blocker: 'text_too_long' }],
  },
  {
    name: 'a YouTube derived title',
    drafts: [{ accountId: 'acc_yt', text: 'A long description that becomes the title. '.repeat(4) }],
    expect: [{ blocker: 'media_required' }],
  },
  {
    name: 'hashtags folded past the X limit',
    drafts: [{ accountId: 'acc_x', text: 'y'.repeat(270), hashtags: ['launch', 'shipping'] }],
    expect: [{ blocker: 'text_too_long' }],
  },
  {
    name: 'a bad Instagram tag',
    drafts: [{ accountId: 'acc_ig', text: 'Photo', userTags: [{ type: 'photo_tag', username: 'not a name!' }] }],
    media: [PHOTO],
    expect: ['invalid_instagram_tag'],
  },
  {
    name: 'a LinkedIn company the text does not mention',
    drafts: [{ accountId: 'acc_li', text: 'Shipped', userTags: [{ company: 'https://www.linkedin.com/company/acme' }] }],
    expect: ['linkedin_company_not_in_text'],
  },
  {
    name: 'a company tag on X',
    drafts: [{ accountId: 'acc_x', text: '@acme', userTags: [{ company: 'https://www.linkedin.com/company/acme' }] }],
    expect: ['linkedin_company_wrong_platform'],
  },
]

describe('MCP drafts and the API agree', () => {
  it.each(CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const { mcp, api } = await runBoth(c.drafts, c.media ?? [])

    expect(mcp.posts).toHaveLength(c.drafts.length)
    expect(api.posts).toHaveLength(c.drafts.length)

    c.expect.forEach((want, i) => {
      const row = mcp.posts[i]
      const result = api.posts[i]
      if (typeof want === 'string') {
        expect(row.status).toBe('rejected')
        expect(publicRefusalCode(row as { error: string })).toBe(want)
        expect(result).toMatchObject({ status: 'rejected', reason: want, id: null, readiness: null })
        return
      }
      expect(row.status).toBe('created')
      expect(result.status).toBe('accepted')
      const readiness = result.readiness as Doc
      expect(readiness).toEqual({
        characterCount: row.characterCount,
        characterLimit: row.characterLimit ?? null,
        overLimit: row.overLimit === true,
        mediaRequired: Boolean(row.mediaRequired),
        settingsRequired: Boolean(row.settingsRequired),
        publishBlocker: blockerFromDraftRow(row),
      })
      expect(readiness.publishBlocker).toBe(want.blocker)
      expect(result.editUrl).toBe(`https://antwork.io/workspace/${WID}/compose?postId=${result.id}`)
    })
  })

  it('stores the same post both ways: text with hashtags folded, settings and board', async () => {
    await runBoth([{ accountId: 'acc_pin', text: 'Pin it', hashtags: ['food'], pinterestBoardId: 'b2', platformOptions: { pinTitle: 'Soup' } }], [PHOTO])
    const written = [...posts.values()].map((p) => ({
      content: { text: (p.content as Doc).text, hashtags: (p.content as Doc).hashtags },
      platformMetadata: p.platformMetadata,
      accountId: p.accountId,
      platform: p.platform,
      status: p.status,
    }))
    expect(written).toHaveLength(2)
    expect(written[0]).toEqual(written[1])
  })

  it('options on a platform with none: the API refuses them, an MCP draft ignores them with a note', async () => {
    // Deliberate (2026-11-09): the agent's draft publishes the same either
    // way, so refusing it only cost a retry; an API caller gets the code.
    const { mcp, api } = await runBoth([{ accountId: 'acc_li', text: 'Post', platformOptions: { title: 'x' } }])
    expect(mcp.posts[0]).toMatchObject({ status: 'created', note: 'platform_options was ignored: linkedin posts take only firstComment.' })
    expect(api.posts[0]).toMatchObject({ status: 'rejected', reason: 'invalid_option' })
  })

  it('mints the campaign id the same way for a variant pair', async () => {
    const { mcp, api } = await runBoth([
      { accountId: 'acc_x', text: 'A' },
      { accountId: 'acc_x', text: 'B' },
    ])
    expect(mcp.campaignId).toMatch(/^camp-[0-9a-f]{12}$/)
    expect(api.campaignId).toMatch(/^camp-[0-9a-f]{12}$/)
  })

  it('maps every code the draft builder can refuse with', () => {
    const sources = ['src/lib/posts/draft-input.ts', 'src/lib/posts/draft-entries.ts', 'src/lib/posts/edit-input.ts', 'src/lib/posts/dispatch-guards.ts']
      .map((f) => readFileSync(join(process.cwd(), f), 'utf8'))
      .join('\n')
    const codes = new Set([...sources.matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1]))
    // `media_not_in_library` refuses the whole request, as a documented error code.
    codes.delete('media_not_in_library')
    for (const code of codes) expect(Object.keys(ENGINE_TO_PUBLIC)).toContain(code)
  })
})

// ---------------------------------------------------------------------------
// Edits: MCP `update_post` (the internal `update-post` route) and PATCH /api/v1/posts/{id}
// ---------------------------------------------------------------------------

const DAY = 24 * 60 * 60 * 1000
const at = (days: number) => new Date(Date.now() + days * DAY)
const ts = (d: Date) => ({ __timestamp: d.toISOString(), toDate: () => d })

/** A stored post on one of the fixture's accounts. */
function seedPost(id: string, fields: Doc): Doc {
  const account = store.accounts[fields.accountId as string]
  const post: Doc = {
    workspaceId: WID,
    ownerId: OWNER,
    createdVia: 'mcp',
    platform: account?.platform,
    status: 'draft',
    content: { text: 'Shipping today', hashtags: [], mediaUrls: [] },
    scheduledFor: ts(at(1)),
    ...fields,
  }
  posts.set(id, post)
  return post
}

type Commit = 'quota' | 'daily_cap' | 'posting_guard'

function commitRefusalFor(kind: Commit, platform: string, postId: string): Error {
  if (kind === 'daily_cap') return new DailyCapRefusal({ platform, cap: 3, tier: 'free', paidCap: 10, nextFreeAt: at(3) })
  if (kind === 'posting_guard') return new PostingGuardRefusal({ code: 'duplicate_post', platform, duplicateOf: 'p_other' })
  const quota = { plan: 'free', used: 10, limit: 10, remaining: 0, cycle: { start: at(-10), end: at(20) } } as QuotaSnapshot
  return new PostQuotaExceededError(quota, postId)
}

/**
 * The tool's refusal in the API's words: its coded payloads through
 * `refusal-codes.ts`, plus the few it words as sentences.
 */
function mcpPublicCode(refused: Doc): string {
  const error = String(refused.error ?? '')
  const named: Record<string, string> = {
    schedule_in_past: 'scheduled_for_in_past',
    schedule_too_far: 'scheduled_for_too_far',
    post_already_published: 'post_already_published',
  }
  if (named[error]) return named[error]
  if (error.startsWith('Updated other fields but failed to reschedule:')) return 'pinterest_board_required'
  return publicRefusalCode(refused as { error: string })
}

/** One edit, as the tool sends it to the agent's route and as an API caller sends it. */
interface EditCase {
  name: string
  post: Doc
  mcp: Doc
  api: Doc
  commit?: Commit
  /** The API's refusal code, or null when both apply the edit. */
  expect: string | null
  /** Whether the edit is written although the new time was refused. */
  kept?: boolean
}

// One instant per time named below, shared by both sides of a case.
const IN_4_DAYS = at(4).toISOString()
const YESTERDAY = at(-1).toISOString()
const IN_200_DAYS = at(200).toISOString()

const PIN_PHOTO = { accountId: 'acc_pin', content: { text: 'Pin it', hashtags: [], mediaUrls: [PHOTO] } }

const EDIT_CASES: EditCase[] = [
  { name: 'text', post: { accountId: 'acc_x' }, mcp: { text: 'New text' }, api: { text: 'New text' }, expect: null },
  {
    name: 'hashtags folded into the text',
    post: { accountId: 'acc_x' },
    mcp: { text: 'New text', hashtags: ['ai', 'build'] },
    api: { text: 'New text', hashtags: ['ai', 'build'] },
    expect: null,
  },
  { name: 'YouTube keeps hashtags as tags', post: { accountId: 'acc_yt' }, mcp: { hashtags: ['demo'] }, api: { hashtags: ['demo'] }, expect: null },
  {
    name: 'YouTube settings merged, one removed',
    post: { accountId: 'acc_yt', platformMetadata: { acc_yt: { privacyStatus: 'public', title: 'Demo' } } },
    mcp: { platformOptions: { privacyStatus: 'unlisted', title: null } },
    api: { options: { privacyStatus: 'unlisted', title: null } },
    expect: null,
  },
  { name: 'an unknown option', post: { accountId: 'acc_yt' }, mcp: { platformOptions: { colour: 'red' } }, api: { options: { colour: 'red' } }, expect: 'invalid_option' },
  {
    name: 'TikTok settings',
    post: { accountId: 'acc_tt' },
    mcp: { platformOptions: { privacyLevel: 'SELF_ONLY' } },
    api: { options: { privacyLevel: 'SELF_ONLY' } },
    expect: 'tiktok_settings_need_the_creator',
  },
  { name: 'moved to LinkedIn', post: { accountId: 'acc_x' }, mcp: { accountId: 'acc_li' }, api: { accountId: 'acc_li' }, expect: null },
  { name: 'moved to a disconnected account', post: { accountId: 'acc_x' }, mcp: { accountId: 'acc_off' }, api: { accountId: 'acc_off' }, expect: 'account_unresolved' },
  { name: 'moved to another workspace', post: { accountId: 'acc_x' }, mcp: { accountId: 'acc_other' }, api: { accountId: 'acc_other' }, expect: 'account_unresolved' },
  { name: 'a Pinterest board', post: PIN_PHOTO, mcp: { pinterestBoardId: 'b2' }, api: { options: { boardId: 'b2' } }, expect: null },
  { name: 'a Pinterest board it does not have', post: PIN_PHOTO, mcp: { pinterestBoardId: 'b9' }, api: { options: { boardId: 'b9' } }, expect: 'unknown_pinterest_board' },
  {
    name: 'a new Pinterest board',
    post: PIN_PHOTO,
    mcp: { platformOptions: { newBoardName: 'Launch', pinTitle: 'Launch pin' } },
    api: { newBoardName: 'Launch', options: { pinTitle: 'Launch pin' } },
    expect: null,
  },
  {
    name: 'a new board Pinterest refuses',
    post: PIN_PHOTO,
    mcp: { platformOptions: { newBoardName: 'Recipes' } },
    api: { newBoardName: 'Recipes' },
    expect: 'pinterest_board_create_failed',
  },
  {
    name: 'a board and a new board',
    post: PIN_PHOTO,
    mcp: { pinterestBoardId: 'b1', platformOptions: { newBoardName: 'Other' } },
    api: { newBoardName: 'Other', options: { boardId: 'b1' } },
    expect: 'invalid_option',
  },
  {
    name: 'moved back to draft',
    post: { accountId: 'acc_x', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { status: 'draft', text: 'Back to the drawing board' },
    api: { status: 'draft', text: 'Back to the drawing board' },
    expect: null,
  },
  {
    name: 'rescheduled',
    post: { accountId: 'acc_x', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { status: 'scheduled', scheduledFor: IN_4_DAYS },
    api: { scheduledFor: IN_4_DAYS },
    expect: null,
  },
  {
    name: 'rescheduled over the X limit',
    post: { accountId: 'acc_x', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { text: 'a'.repeat(300), status: 'scheduled', scheduledFor: IN_4_DAYS },
    api: { text: 'a'.repeat(300), scheduledFor: IN_4_DAYS },
    expect: 'text_too_long',
  },
  {
    name: 'rescheduled into the past',
    post: { accountId: 'acc_x', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { status: 'scheduled', scheduledFor: YESTERDAY },
    api: { scheduledFor: YESTERDAY },
    expect: 'scheduled_for_in_past',
  },
  {
    name: 'rescheduled past the window',
    post: { accountId: 'acc_x', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { status: 'scheduled', scheduledFor: IN_200_DAYS },
    api: { scheduledFor: IN_200_DAYS },
    expect: 'scheduled_for_too_far',
  },
  {
    name: 'rescheduled into a full day (daily cap)',
    post: { accountId: 'acc_li', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { text: 'Saved anyway', status: 'scheduled', scheduledFor: IN_4_DAYS },
    api: { text: 'Saved anyway', scheduledFor: IN_4_DAYS },
    commit: 'daily_cap',
    expect: 'daily_cap_reached',
    kept: true,
  },
  {
    name: 'rescheduled past the plan (quota)',
    post: { accountId: 'acc_li', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { status: 'scheduled', scheduledFor: IN_4_DAYS },
    api: { scheduledFor: IN_4_DAYS },
    commit: 'quota',
    expect: 'quota_exceeded',
    kept: true,
  },
  {
    name: 'rescheduled into a duplicate',
    post: { accountId: 'acc_x', status: 'scheduled', cloudTaskName: 'tasks/old' },
    mcp: { status: 'scheduled', scheduledFor: IN_4_DAYS },
    api: { scheduledFor: IN_4_DAYS },
    commit: 'posting_guard',
    expect: 'duplicate_post',
    kept: true,
  },
  {
    name: 'a published post on a platform with no edit',
    post: { accountId: 'acc_x', status: 'published' },
    mcp: { text: 'x' },
    api: { text: 'x' },
    expect: 'edit_not_supported_on_platform',
  },
  {
    name: 'a published post, more than its text',
    post: { accountId: 'acc_li', status: 'published' },
    mcp: { text: 'x', hashtags: ['ai'] },
    api: { text: 'x', hashtags: ['ai'] },
    expect: 'post_already_published',
  },
]

/** The parts of a post an edit decides, for comparing the two writes. */
const shape = (p: Doc | undefined) => {
  if (!p) return p
  const when = p.scheduledFor as { toDate?: () => Date } | undefined
  return {
    status: p.status,
    accountId: p.accountId,
    platform: p.platform,
    content: p.content,
    platformMetadata: p.platformMetadata,
    scheduledFor: when?.toDate ? when.toDate().toISOString() : when,
    cloudTaskName: p.cloudTaskName,
  }
}

describe('MCP edits and PATCH /api/v1/posts/{id} agree', () => {
  let commit: Commit | undefined
  beforeEach(() => {
    commit = undefined
    ;(commitPost as jest.Mock).mockImplementation(async (input: { postId: string; toStatus: string; deliverAt: Date }) => {
      const post = posts.get(input.postId)!
      if (commit) throw commitRefusalFor(commit, String(post.platform), input.postId)
      Object.assign(post, { status: input.toStatus, scheduledFor: ts(input.deliverAt) })
      return { postId: input.postId, quota: {} }
    })
    ;(createPinterestBoard as jest.Mock).mockImplementation(async (_token: string, { name }: { name: string }) => {
      if (name === 'Recipes') throw new PinterestBoardCreateError(400, JSON.stringify({ message: 'Board name already used' }))
      return { id: 'b_new', name, description: '' }
    })
  })

  async function runEdit(c: EditCase) {
    commit = c.commit
    const template = clone(seedPost('p1', JSON.parse(JSON.stringify(c.post))))
    const before = shape(clone(template))
    const mcpRes = await updateRoute(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => ({ actorId: OWNER, postId: 'p1', ...c.mcp }) } as any,
      { params: Promise.resolve({ workspaceId: WID }) },
    )
    const mcp = (await mcpRes.json()) as Doc
    const mcpPost = shape(clone(posts.get('p1')))

    posts.clear()
    posts.set('p1', clone(template))
    const apiRes = await v1Patch(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => c.api, headers: new Headers() } as any,
      { params: Promise.resolve({ postId: 'p1' }) },
    )
    const api = (await apiRes.json()) as Doc
    const apiPost = shape(clone(posts.get('p1')))
    return { mcp, mcpPost, api, apiStatus: apiRes.status, apiPost, before }
  }

  it.each(EDIT_CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const { mcp, mcpPost, api, apiStatus, apiPost, before } = await runEdit(c)

    if (c.expect === null) {
      expect(mcp.success).toBe(true)
      expect(apiStatus).toBe(200)
      expect(api).toMatchObject({ object: 'post', id: 'p1' })
    } else {
      expect(mcpPublicCode(mcp.refused as Doc)).toBe(c.expect)
      expect((api.error as Doc).code).toBe(c.expect)
      expect(apiStatus).toBeGreaterThanOrEqual(400)
    }
    // The same post either way: the edit written, or nothing, or (a refused
    // new time) the edit kept on the old schedule.
    expect(apiPost).toEqual(mcpPost)
    if (c.expect !== null && !c.kept) expect(apiPost).toEqual(before)
    if (c.kept) expect(api.post).toMatchObject({ object: 'post', id: 'p1', status: 'scheduled' })
  })

  it('agrees on the readiness of the edited post', async () => {
    const { mcp, api } = await runEdit(EDIT_CASES.find((c) => c.name === 'moved to LinkedIn')!)
    const readiness = api.readiness as Doc
    expect(readiness.characterCount).toBe(mcp.characterCount)
    expect(readiness.characterLimit).toBe(mcp.characterLimit ?? null)
    expect(readiness.overLimit).toBe(mcp.overLimit === true)
  })
})

// ---------------------------------------------------------------------------
// Media: MCP `attach_media` (the internal `post-media` route, replace mode) and
// PUT /api/v1/posts/{id}/media
// ---------------------------------------------------------------------------

describe('MCP attach_media and PUT /api/v1/posts/{id}/media agree', () => {
  const OUTSIDE = 'https://cdn.example.com/elsewhere.jpg'
  const LIBRARY_VIDEO = 'https://cdn.example.com/media/clip1'

  const MEDIA_CASES: Array<{ name: string; post: Doc; media: string[]; expect: string | null }> = [
    { name: 'a library photo on Instagram', post: { accountId: 'acc_ig' }, media: [PHOTO], expect: null },
    { name: 'a library video without an extension', post: { accountId: 'acc_tt' }, media: [LIBRARY_VIDEO], expect: null },
    { name: 'reordered and trimmed', post: { accountId: 'acc_x', content: { text: 't', mediaUrls: [LIBRARY_VIDEO, PHOTO] } }, media: [PHOTO], expect: null },
    { name: 'cleared', post: { accountId: 'acc_x', content: { text: 't', mediaUrls: [PHOTO] } }, media: [], expect: null },
    { name: 'a file outside the library', post: { accountId: 'acc_ig' }, media: [OUTSIDE], expect: 'media_not_in_library' },
  ]

  it.each(MEDIA_CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const template = clone(seedPost('p1', JSON.parse(JSON.stringify(c.post))))
    const mcpRes = await postMediaRoute(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => ({ actorId: OWNER, postIds: ['p1'], mediaUrls: c.media, mode: 'replace' }) } as any,
      { params: Promise.resolve({ workspaceId: WID }) },
    )
    const mcp = (await mcpRes.json()) as Doc
    const mcpPost = shape(clone(posts.get('p1')))

    posts.clear()
    posts.set('p1', clone(template))
    const apiRes = await v1PutMedia(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => ({ media: c.media }), headers: new Headers() } as any,
      { params: Promise.resolve({ postId: 'p1' }) },
    )
    const api = (await apiRes.json()) as Doc
    const apiPost = shape(clone(posts.get('p1')))

    if (c.expect === null) {
      expect(mcp.attached).toEqual(['p1'])
      expect(apiRes.status).toBe(200)
      expect(api.mediaUrls).toEqual(c.media)
      // The platform's media rule on the resulting list: a blocker on one side is one on the other.
      expect(Boolean((mcp.publishBlockers as Doc)?.p1)).toBe((api.readiness as Doc).mediaRequired === true)
    } else {
      expect(mcp.error).toBe(c.expect)
      expect((api.error as Doc).code).toBe(c.expect)
    }
    expect(apiPost).toEqual(mcpPost)
  })
})

// ---------------------------------------------------------------------------
// Sending: MCP `publish_post` / `schedule_post` (the internal `publish-post`,
// `schedule-post` and, for a failed post, `retry-post` routes) and
// POST /api/v1/posts/{id}/publish and /schedule
// ---------------------------------------------------------------------------

describe('MCP publish_post / schedule_post and the API send endpoints agree', () => {
  const VIDEO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws1%2Fmedia%2Fclip.mp4?alt=media&token=t2'
  let commit: Commit | undefined

  beforeEach(() => {
    commit = undefined
    ;(commitPost as jest.Mock).mockImplementation(async (input: { postId: string; toStatus: string; deliverAt: Date; fields?: Doc }) => {
      const post = posts.get(input.postId)!
      if (commit) throw commitRefusalFor(commit, String(post.platform), input.postId)
      Object.assign(post, { status: input.toStatus, scheduledFor: ts(input.deliverAt) })
      if (input.fields) applyUpdate(post, input.fields)
      return { postId: input.postId, quota: {} }
    })
  })

  /** The agent route's refusal in the API's words. */
  const agentCode = (body: Doc) => (typeof body.code === 'string' ? body.code : publicRefusalCode(body as { error: string }))

  interface SendCase {
    name: string
    post: Doc
    mode: 'publish' | 'schedule'
    commit?: Commit
    expect: string | null
    /** The user's TikTok answers: MCP `tiktok_settings`, the API's `tiktokSettings`. */
    tiktokSettings?: Doc
  }

  const TIKTOK_ANSWERS = {
    privacyLevel: 'MUTUAL_FOLLOW_FRIENDS',
    allowComment: true,
    allowDuet: false,
    allowStitch: false,
    commercialContent: { enabled: true, yourBrand: true },
    userConsented: true,
  }

  const TIKTOK_VIDEO = { accountId: 'acc_tt', content: { text: 'New clip', hashtags: [], mediaUrls: [VIDEO] } }

  const SEND_CASES: SendCase[] = [
    { name: 'publish a draft', post: { accountId: 'acc_x' }, mode: 'publish', expect: null },
    { name: 'publish over the X limit', post: { accountId: 'acc_x', content: { text: 'a'.repeat(300), mediaUrls: [] } }, mode: 'publish', expect: 'text_too_long' },
    { name: 'publish TikTok without the user\'s choices', post: TIKTOK_VIDEO, mode: 'publish', expect: 'tiktok_choices_needed' },
    { name: 'publish TikTok with the user\'s choices', post: TIKTOK_VIDEO, mode: 'publish', tiktokSettings: TIKTOK_ANSWERS, expect: null },
    {
      name: 'publish TikTok without consent',
      post: TIKTOK_VIDEO,
      mode: 'publish',
      tiktokSettings: { ...TIKTOK_ANSWERS, userConsented: false },
      expect: 'tiktok_choices_needed',
    },
    {
      name: 'publish TikTok with an interaction the creator disabled',
      post: TIKTOK_VIDEO,
      mode: 'publish',
      tiktokSettings: { ...TIKTOK_ANSWERS, allowDuet: true },
      expect: 'tiktok_choices_needed',
    },
    {
      name: 'publish TikTok with an audience not offered',
      post: TIKTOK_VIDEO,
      mode: 'publish',
      tiktokSettings: { ...TIKTOK_ANSWERS, privacyLevel: 'FOLLOWER_OF_CREATOR' },
      expect: 'tiktok_choices_needed',
    },
    {
      name: 'new answers replace what the post held, and nothing else carries',
      post: { ...TIKTOK_VIDEO, platformMetadata: { acc_tt: { privacyLevel: 'SELF_ONLY', allowStitch: true, brandedContent: true } } },
      mode: 'publish',
      tiktokSettings: TIKTOK_ANSWERS,
      expect: null,
    },
    { name: 'TikTok settings on a post for another platform', post: { accountId: 'acc_x' }, mode: 'publish', tiktokSettings: TIKTOK_ANSWERS, expect: 'invalid_option' },
    {
      name: 'publish TikTok once the owner picked the audience',
      post: { ...TIKTOK_VIDEO, platformMetadata: { acc_tt: { privacyLevel: 'PUBLIC_TO_EVERYONE' } } },
      mode: 'publish',
      expect: null,
    },
    { name: 'publish TikTok without a video', post: { accountId: 'acc_tt', platformMetadata: { acc_tt: { privacyLevel: 'SELF_ONLY' } } }, mode: 'publish', expect: 'media_required' },
    { name: 'publish a pin with no board', post: { accountId: 'acc_pin_empty', content: { text: 'Pin', mediaUrls: [PHOTO] } }, mode: 'publish', expect: 'pinterest_board_required' },
    { name: 'publish a published post', post: { accountId: 'acc_x', status: 'published' }, mode: 'publish', expect: 'post_already_published' },
    { name: 'publish into a full day (daily cap)', post: { accountId: 'acc_li' }, mode: 'publish', commit: 'daily_cap', expect: 'daily_cap_reached' },
    { name: 'publish past the plan (quota)', post: { accountId: 'acc_li' }, mode: 'publish', commit: 'quota', expect: 'quota_exceeded' },
    { name: 'publish a duplicate', post: { accountId: 'acc_x' }, mode: 'publish', commit: 'posting_guard', expect: 'duplicate_post' },
    { name: 'retry a failed post', post: { accountId: 'acc_x', status: 'failed', platformStatus: { x: { status: 'failed', errorMessage: 'boom' } } }, mode: 'publish', expect: null },
    { name: 'retry a failed post now over the limit', post: { accountId: 'acc_x', status: 'failed', content: { text: 'a'.repeat(300), mediaUrls: [] } }, mode: 'publish', expect: 'text_too_long' },
    { name: 'schedule a draft', post: { accountId: 'acc_x' }, mode: 'schedule', expect: null },
    { name: 'reschedule a scheduled post', post: { accountId: 'acc_x', status: 'scheduled', cloudTaskName: 'tasks/old' }, mode: 'schedule', expect: null },
    { name: 'schedule over the X limit', post: { accountId: 'acc_x', content: { text: 'a'.repeat(300), mediaUrls: [] } }, mode: 'schedule', expect: 'text_too_long' },
    { name: 'schedule into a full day (daily cap)', post: { accountId: 'acc_li' }, mode: 'schedule', commit: 'daily_cap', expect: 'daily_cap_reached' },
    { name: 'schedule past the plan (quota)', post: { accountId: 'acc_li' }, mode: 'schedule', commit: 'quota', expect: 'quota_exceeded' },
    { name: 'schedule TikTok without the user\'s choices', post: TIKTOK_VIDEO, mode: 'schedule', expect: 'tiktok_choices_needed' },
    { name: 'schedule TikTok with the user\'s choices', post: TIKTOK_VIDEO, mode: 'schedule', tiktokSettings: TIKTOK_ANSWERS, expect: null },
  ]

  /** What a send decides, without the instant a publish picks for itself. */
  const sent = (p: Doc | undefined, mode: SendCase['mode']) => {
    const s = shape(p) as Doc
    return mode === 'publish' ? { ...s, scheduledFor: Boolean(s.scheduledFor) } : s
  }

  it.each(SEND_CASES.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    commit = c.commit
    const template = clone(seedPost('p1', JSON.parse(JSON.stringify(c.post))))
    const tiktok = c.tiktokSettings ? { tiktokSettings: c.tiktokSettings } : {}
    const agentBody = c.mode === 'schedule' ? { postId: 'p1', scheduledFor: IN_4_DAYS, ...tiktok } : { postId: 'p1', ...tiktok }
    const agentRoute = c.mode === 'schedule' ? scheduleRoute : template.status === 'failed' ? retryRoute : publishRoute
    const mcpRes = await agentRoute(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => agentBody } as any,
      { params: Promise.resolve({ workspaceId: WID }) },
    )
    const mcp = (await mcpRes.json()) as Doc
    const mcpPost = sent(clone(posts.get('p1')), c.mode)

    posts.clear()
    posts.set('p1', clone(template))
    const apiRoute = c.mode === 'schedule' ? v1Schedule : v1Publish
    const apiRes = await apiRoute(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => (c.mode === 'schedule' ? { scheduledFor: IN_4_DAYS, ...tiktok } : tiktok), headers: new Headers() } as any,
      { params: Promise.resolve({ postId: 'p1' }) },
    )
    const api = (await apiRes.json()) as Doc
    const apiPost = sent(clone(posts.get('p1')), c.mode)

    if (c.expect === null) {
      expect(mcp.success).toBe(true)
      expect(apiRes.status).toBe(202)
      expect(api).toMatchObject({ object: 'post', id: 'p1', status: 'scheduled', retried: template.status === 'failed' })
    } else {
      expect(mcpRes.status).toBeGreaterThanOrEqual(400)
      expect(agentCode(mcp)).toBe(c.expect)
      expect((api.error as Doc).code).toBe(c.expect)
      // The same questions and the same problems both ways in; only the
      // parameter `nextStep` names differs (`tiktok_settings` / `tiktokSettings`).
      if (c.expect === 'tiktok_choices_needed') {
        const strip = (choices: Doc) => ({ ...choices, nextStep: undefined })
        expect(strip((api.error as Doc).tiktokChoices as Doc)).toEqual(strip(mcp.tiktokChoices as Doc))
        expect((api.error as Doc).problems).toEqual(mcp.problems)
        expect((mcp.tiktokChoices as Doc).privacyLevel).toMatchObject({ default: null })
      }
    }
    expect(apiPost).toEqual(mcpPost)
    if (c.tiktokSettings && c.expect === null && c.post.accountId === 'acc_tt') {
      // Stored on this post, as the publisher reads it, and nothing kept from before.
      expect((mcpPost as Doc).platformMetadata).toEqual({
        acc_tt: {
          privacyLevel: 'MUTUAL_FOLLOW_FRIENDS',
          allowComments: true,
          allowDuet: false,
          allowStitch: false,
          brandedContent: false,
          brandOrganic: true,
          aiGenerated: false,
        },
      })
    }
  })
})

describe('a campaign publish answers each post as the agent route answers it', () => {
  it('sends, refuses and retries the posts of one campaign, each on its own', async () => {
    ;(commitPost as jest.Mock).mockImplementation(async (input: { postId: string; toStatus: string; deliverAt: Date }) => {
      Object.assign(posts.get(input.postId)!, { status: input.toStatus, scheduledFor: ts(input.deliverAt) })
      return { postId: input.postId, quota: {} }
    })
    const seeds: Array<[string, Doc]> = [
      ['c1', { accountId: 'acc_li', campaignId: 'camp-aaaaaaaaaaaa', createdAt: { toMillis: () => 1 } }],
      ['c2', { accountId: 'acc_x', campaignId: 'camp-aaaaaaaaaaaa', content: { text: 'a'.repeat(300), mediaUrls: [] }, createdAt: { toMillis: () => 2 } }],
      ['c3', { accountId: 'acc_x', campaignId: 'camp-aaaaaaaaaaaa', status: 'failed', createdAt: { toMillis: () => 3 } }],
    ]

    // The agent's routes, one post at a time (what MCP `publish_post(campaign_id=…)` calls).
    for (const [id, fields] of seeds) seedPost(id, clone(fields))
    const agent: Record<string, string | null> = {}
    for (const [id, fields] of seeds) {
      const route = fields.status === 'failed' ? retryRoute : publishRoute
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await route({ json: async () => ({ postId: id }) } as any, { params: Promise.resolve({ workspaceId: WID }) })
      const body = (await res.json()) as Doc
      agent[id] = res.status < 400 ? null : typeof body.code === 'string' ? body.code : publicRefusalCode(body as { error: string })
    }

    posts.clear()
    for (const [id, fields] of seeds) seedPost(id, clone(fields))
    const res = await v1PublishCampaign(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => ({}), headers: new Headers() } as any,
      { params: Promise.resolve({ campaignId: 'camp-aaaaaaaaaaaa' }) },
    )
    expect(res.status).toBe(202)
    const batch = (await res.json()) as { posts: Doc[] }
    expect(Object.fromEntries(batch.posts.map((r) => [r.id, r.reason]))).toEqual(agent)
    expect(agent).toEqual({ c1: null, c2: 'text_too_long', c3: null })
    expect(batch.posts.find((r) => r.id === 'c3')?.retried).toBe(true)
  })
})

describe('a campaign with TikTok posts asks per post', () => {
  const VIDEO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws1%2Fmedia%2Fclip.mp4?alt=media&token=t2'
  const ANSWERS = {
    privacyLevel: 'PUBLIC_TO_EVERYONE',
    allowComment: false,
    allowDuet: false,
    allowStitch: false,
    commercialContent: { enabled: false },
    userConsented: true,
  }

  it('takes settings keyed by post id; a TikTok post without its own is asked about alone', async () => {
    ;(commitPost as jest.Mock).mockImplementation(async (input: { postId: string; toStatus: string; deliverAt: Date }) => {
      Object.assign(posts.get(input.postId)!, { status: input.toStatus, scheduledFor: ts(input.deliverAt) })
      return { postId: input.postId, quota: {} }
    })
    const tt = { accountId: 'acc_tt', campaignId: 'camp-bbbbbbbbbbbb', content: { text: 'clip', hashtags: [], mediaUrls: [VIDEO] } }
    const seeds: Array<[string, Doc]> = [
      ['t1', { ...tt, createdAt: { toMillis: () => 1 } }],
      ['t2', { ...tt, createdAt: { toMillis: () => 2 } }],
      ['x1', { accountId: 'acc_x', campaignId: 'camp-bbbbbbbbbbbb', createdAt: { toMillis: () => 3 } }],
    ]
    const settings = { t1: ANSWERS }

    // The agent's route per post, as MCP `publish_post(campaign_id=…, tiktok_settings={t1: …})` calls it.
    for (const [id, fields] of seeds) seedPost(id, clone(fields))
    const agent: Record<string, string | null> = {}
    for (const [id] of seeds) {
      const body = { postId: id, ...(id in settings ? { tiktokSettings: settings[id as 't1'] } : {}) }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await publishRoute({ json: async () => body } as any, { params: Promise.resolve({ workspaceId: WID }) })
      const json = (await res.json()) as Doc
      agent[id] = res.status < 400 ? null : publicRefusalCode(json as { error: string })
    }

    posts.clear()
    for (const [id, fields] of seeds) seedPost(id, clone(fields))
    const res = await v1PublishCampaign(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => ({ tiktokSettings: settings }), headers: new Headers() } as any,
      { params: Promise.resolve({ campaignId: 'camp-bbbbbbbbbbbb' }) },
    )
    expect(res.status).toBe(202)
    const batch = (await res.json()) as { posts: Doc[] }
    expect(Object.fromEntries(batch.posts.map((r) => [r.id, r.reason]))).toEqual(agent)
    expect(agent).toEqual({ t1: null, t2: 'tiktok_choices_needed', x1: null })
    expect(batch.posts.find((r) => r.id === 't2')?.tiktokChoices).toMatchObject({ creator: { nickname: 'Antwork' } })
    // t1's answers stay on t1.
    expect((posts.get('t2')!.platformMetadata as Doc | undefined)?.acc_tt).toBeUndefined()
  })

  it('one answer covers every TikTok post of one account, as MCP\'s flat tiktok_settings (#3047)', async () => {
    ;(commitPost as jest.Mock).mockImplementation(async (input: { postId: string; toStatus: string; deliverAt: Date }) => {
      Object.assign(posts.get(input.postId)!, { status: input.toStatus, scheduledFor: ts(input.deliverAt) })
      return { postId: input.postId, quota: {} }
    })
    const tt = { accountId: 'acc_tt', campaignId: 'camp-cccccccccccc', content: { text: 'clip', hashtags: [], mediaUrls: [VIDEO] } }
    posts.clear()
    seedPost('t1', { ...tt, createdAt: { toMillis: () => 1 } })
    seedPost('t2', { ...tt, createdAt: { toMillis: () => 2 } })
    seedPost('x1', { accountId: 'acc_x', campaignId: 'camp-cccccccccccc', createdAt: { toMillis: () => 3 } })
    const res = await v1PublishCampaign(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => ({ tiktokSettings: ANSWERS }), headers: new Headers() } as any,
      { params: Promise.resolve({ campaignId: 'camp-cccccccccccc' }) },
    )
    expect(res.status).toBe(202)
    const batch = (await res.json()) as { posts: Doc[] }
    expect(Object.fromEntries(batch.posts.map((r) => [r.id, r.reason]))).toEqual({ t1: null, t2: null, x1: null })
    for (const id of ['t1', 't2']) {
      expect((posts.get(id)!.platformMetadata as Doc).acc_tt).toMatchObject({ privacyLevel: 'PUBLIC_TO_EVERYONE' })
    }
  })
})

describe('campaignTikTokSettings', () => {
  const snap = (id: string, platform: string, accountId: string) => ({ id, data: () => ({ platform, accountId }) }) as never
  const ANSWER = { privacyLevel: 'SELF_ONLY', userConsented: true }

  it('keys one answer to every TikTok post of one account, and none of the others', () => {
    expect(campaignTikTokSettings([snap('t1', 'tiktok', 'a'), snap('t2', 'tiktok', 'a'), snap('x', 'x', 'b')], ANSWER)).toEqual({
      ok: true,
      settings: { t1: ANSWER, t2: ANSWER },
    })
  })

  it('never shares one answer across two TikTok accounts', () => {
    const out = campaignTikTokSettings([snap('t1', 'tiktok', 'a'), snap('t2', 'tiktok', 'b')], ANSWER)
    expect(out).toMatchObject({ ok: false, message: expect.stringContaining('several accounts') })
  })

  it('a useLast yes uses each account\'s own last answers', () => {
    const useLast = { useLast: true, userConsented: true }
    expect(campaignTikTokSettings([snap('t1', 'tiktok', 'a'), snap('t2', 'tiktok', 'b')], useLast)).toEqual({
      ok: true,
      settings: { t1: useLast, t2: useLast },
    })
  })

  it('passes settings keyed by post id through', () => {
    const keyed = { t1: ANSWER }
    expect(campaignTikTokSettings([snap('t1', 'tiktok', 'a'), snap('t2', 'tiktok', 'b')], keyed)).toEqual({ ok: true, settings: keyed })
  })
})
