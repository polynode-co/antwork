/**
 * MCP and the public API refuse and flag the same posts.
 *
 * Each case runs through the agent's internal `drafts` route (what MCP
 * `create_post` / `create_campaign` call once the agent's switch is on) and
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

function makeQuery(rows: Doc[], filters: Array<[string, string, unknown]>) {
  return {
    where: (field: string, op: string, value: unknown) => makeQuery(rows, [...filters, [field, op, value]]),
    get: async () => ({
      docs: rows
        .filter((d) => filters.every(([f, op, v]) => (op === 'in' ? (v as unknown[]).includes(d[f]) : d[f] === v)))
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
        if (posts.has(id)) throw Object.assign(new Error('ALREADY_EXISTS'), { code: 6 })
        posts.set(id, data)
      },
    }),
    where: (f: string, op: string, v: unknown) => {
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

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: (name: string) => db.collection(name),
    getAll: (...refs: Array<{ __collection: string; id: string }>) => db.getAll(...refs),
  })),
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: () => ({ __timestamp: 'now' }),
    fromDate: (d: Date) => ({ __timestamp: d.toISOString() }),
    fromMillis: (m: number) => ({ __timestamp: m }),
  },
  FieldPath: { documentId: () => '__name__' },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/services/cloud-tasks-service', () => ({ CloudTasksService: { schedulePost: jest.fn() } }))
jest.mock('@/lib/posts/commit-post', () => ({ commitPost: jest.fn(), PostQuotaExceededError: class extends Error {} }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async (a: { id: string }) => a.id) }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/boards', () => {
  const actual = jest.requireActual('@/lib/platforms/pinterest/boards')
  return { ...actual, listPinterestBoards: jest.fn() }
})
jest.mock('@/lib/platforms/linkedin/companies', () => ({ findLinkedInCompany: jest.fn() }))
jest.mock('@/lib/api-v1/authenticate', () => ({ authenticateApiV1: jest.fn() }))
jest.mock('@/lib/api-v1/workspace', () => ({ resolveWorkspace: jest.fn() }))

import { POST as draftsRoute } from '@/app/api/internal/workspace/[workspaceId]/drafts/route'
import { POST as v1Route } from '@/app/api/v1/posts/route'
import { authenticateApiV1 } from '@/lib/api-v1/authenticate'
import { resolveWorkspace } from '@/lib/api-v1/workspace'
import { listPinterestBoards, PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards'
import { findLinkedInCompany } from '@/lib/platforms/linkedin/companies'
import { ENGINE_TO_PUBLIC, publicRefusalCode } from '@/lib/api-v1/refusal-codes'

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
  {
    name: 'options on a platform with none',
    drafts: [{ accountId: 'acc_li', text: 'Post', platformOptions: { title: 'x' } }],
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

  it('mints the campaign id the same way for a variant pair', async () => {
    const { mcp, api } = await runBoth([
      { accountId: 'acc_x', text: 'A' },
      { accountId: 'acc_x', text: 'B' },
    ])
    expect(mcp.campaignId).toMatch(/^camp-[0-9a-f]{12}$/)
    expect(api.campaignId).toMatch(/^camp-[0-9a-f]{12}$/)
  })

  it('maps every code the draft builder can refuse with', () => {
    const sources = ['src/lib/posts/draft-input.ts', 'src/lib/posts/draft-entries.ts', 'src/lib/posts/dispatch-guards.ts']
      .map((f) => readFileSync(join(process.cwd(), f), 'utf8'))
      .join('\n')
    const codes = new Set([...sources.matchAll(/error: '([a-z_]+)'/g)].map((m) => m[1]))
    // `media_not_in_library` refuses the whole request, as a documented error code.
    codes.delete('media_not_in_library')
    // Creating a board is an edit (`newBoardName`), refused on create; it
    // reaches the API with PATCH /api/v1/posts/{id} (plan A4), and its code with it.
    codes.delete('pinterest_board_create_failed')
    for (const code of codes) expect(Object.keys(ENGINE_TO_PUBLIC)).toContain(code)
  })
})
