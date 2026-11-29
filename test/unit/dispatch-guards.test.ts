/**
 * The dispatch guards in the routes that commit a post (PR 4 of the
 * MCP-writes-via-Next plan).
 *
 * The agent's `publish-post`, `schedule-post` and `retry-post` routes refuse,
 * before quota or Cloud Tasks, what the platform would reject, with the
 * payload the agent's `_campaign_dispatch_guards` returned: the same codes,
 * char fields and composer links (`post-readiness-contract.test.ts` holds the
 * payloads to the Python's). The web's retry and edit-to-schedule refuse the
 * same posts with a sentence for the toast.
 */

type Doc = Record<string, unknown>

process.env.APP_URL = 'https://antwork.io'

let posts: Record<string, Doc>
let mediaQueries: string[][]
const media = [{ workspaceId: 'ws-1', url: 'https://cdn.example.com/media/clip1', type: 'video' }]

const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({
      id,
      get: async () => ({ id, exists: name === 'posts' && id in posts, data: () => (name === 'posts' ? { ...posts[id] } : undefined) }),
      update: jest.fn(async () => undefined),
    }),
    where: (f1: string, _o1: string, v1: unknown) => ({
      where: (f2: string, _o2: string, v2: unknown[]) => ({
        get: async () => {
          mediaQueries.push(v2 as string[])
          const rows = name === 'media' ? media.filter((m) => (m as Doc)[f1] === v1 && v2.includes((m as Doc)[f2])) : []
          return { docs: rows.map((m) => ({ id: 'm', data: () => m })) }
        },
      }),
    }),
  }),
}

// The actor check (`internalActorRefusal`) has its own suite, internal-actor.test.ts.
jest.mock('@/lib/mcp/internal-actor', () => ({ internalActorRefusal: jest.fn(async () => null) }))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({ collection: (n: string) => db.collection(n) }) }))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { delete: () => '__delete__' },
  Timestamp: { now: () => 'now', fromDate: (d: Date) => ({ toDate: () => d }) },
}))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/api-auth', () => ({ verifyAuthAndSubscription: jest.fn(async () => ({ userId: 'u1' })) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId), isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))
jest.mock('@/lib/posts/commit-post', () => ({
  ...jest.requireActual('@/lib/posts/commit-post'),
  commitPost: jest.fn(async () => ({ postId: 'p', quota: {} })),
}))
jest.mock('@/lib/posts/retry-post', () => ({
  requeueFailedPost: jest.fn(async () => ({ scheduledFor: new Date('2026-11-01T00:01:00Z'), platform: 'x' })),
}))
jest.mock('@/services/cloud-tasks-service', () => ({
  CloudTasksService: { schedulePost: jest.fn(async () => 'tasks/new'), cancelScheduledPost: jest.fn(async () => true) },
}))

import { POST as publishPost } from '@/app/api/internal/workspace/[workspaceId]/publish-post/route'
import { POST as schedulePost } from '@/app/api/internal/workspace/[workspaceId]/schedule-post/route'
import { POST as retryPost } from '@/app/api/internal/workspace/[workspaceId]/retry-post/route'
import { POST as webRetry } from '@/app/api/posts/retry/route'
import { PUT as webUpdate } from '@/app/api/posts/update/route'
import { commitPost } from '@/lib/posts/commit-post'
import { requeueFailedPost } from '@/lib/posts/retry-post'
import { createCachedLookups } from '@/lib/posts/post-readiness'
import { DISPATCH_GUARD_CODES } from '@/lib/posts/dispatch-guards'

const PHOTO = 'https://firebasestorage.googleapis.com/v0/b/bkt/o/workspaces%2Fws-1%2Fmedia%2Fp.jpg?alt=media'
const SOON = () => new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString()

const base = { workspaceId: 'ws-1', ownerId: 'u1', accountId: 'acc', status: 'draft' }

beforeEach(() => {
  jest.clearAllMocks()
  mediaQueries = []
  posts = {
    over: { ...base, platform: 'x', content: { text: 'a'.repeat(300) } },
    igNoMedia: { ...base, platform: 'instagram', content: { text: 'Hello', mediaUrls: [] } },
    ttNoPrivacy: { ...base, platform: 'tiktok', content: { text: '', mediaUrls: ['https://cdn.example.com/media/clip1'] } },
    ok: { ...base, platform: 'instagram', content: { text: 'Hello', mediaUrls: [PHOTO] } },
    onlyTags: { ...base, platform: 'x', content: { text: '', hashtags: ['launch'] } },
    // #3614: the composer's spoken-language box took any text.
    ytLanguageName: {
      ...base, platform: 'youtube', content: { text: 'My video', mediaUrls: ['https://cdn.example.com/media/clip1'] },
      platformMetadata: { acc: { defaultAudioLanguage: 'Arabic' } },
    },
    ytLanguageCode: {
      ...base, platform: 'youtube', content: { text: 'My video', mediaUrls: ['https://cdn.example.com/media/clip1'] },
      platformMetadata: { acc: { defaultAudioLanguage: 'pt-BR' } },
    },
  }
  for (const id of Object.keys(posts)) posts[id + 'Failed'] = { ...posts[id], status: 'failed' }
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const internal = (route: (r: any, p: any) => Promise<Response>, body: Doc) =>
  route({ json: async () => body }, { params: Promise.resolve({ workspaceId: 'ws-1' }) })

describe.each([
  ['publish-post', (postId: string) => internal(publishPost, { postId })],
  ['schedule-post', (postId: string) => internal(schedulePost, { postId, scheduledFor: SOON() })],
  ['retry-post', (postId: string) => internal(retryPost, { postId: `${postId}Failed` })],
])('the agent route %s', (_name, send) => {
  it('refuses over the limit with the char fields and nothing committed', async () => {
    const res = await send('over')
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body).toMatchObject({
      error: 'over_character_limit',
      characterCount: 300,
      characterLimit: 280,
      charactersRemaining: -20,
      overLimit: true,
    })
    expect(body.postId).toMatch(/^over/)
    expect(commitPost).not.toHaveBeenCalled()
    expect(requeueFailedPost).not.toHaveBeenCalled()
  })

  it('refuses missing media with the media link', async () => {
    const body = await (await send('igNoMedia')).json()
    expect(body).toMatchObject({ error: 'media_required', requiredMedia: 'media' })
    expect(body.mediaUrl).toMatch(/^https:\/\/antwork\.io\/workspace\/ws-1\/compose\?postId=igNoMedia.*focus=media$/)
  })

  it('reads an extension-less library file as its recorded type, and asks for the TikTok audience', async () => {
    const body = await (await send('ttNoPrivacy')).json()
    expect(body).toMatchObject({ error: 'tiktok_privacy_required' })
    expect(body.settingsUrl).toContain('focus=settings')
  })

  it('folds hashtags before the empty-text check (bug 2)', async () => {
    const res = await send('onlyTags')
    expect(res.status).toBe(200)
  })

  it('lets a post that can publish through', async () => {
    const res = await send('ok')
    expect(res.status).toBe(200)
  })

  it('refuses a YouTube spoken language that is not a language code, and takes a code (#3614)', async () => {
    const res = await send('ytLanguageName')
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body).toMatchObject({ error: 'invalid_option', setting: 'defaultAudioLanguage', platform: 'youtube' })
    expect(body.message).toContain('"Arabic" is not a language code')
    expect(body.settingsUrl).toContain('focus=settings')
    expect(commitPost).not.toHaveBeenCalled()
    expect((await send('ytLanguageCode')).status).toBe(200)
  })
})

describe('the web', () => {
  it('retry refuses with a sentence for the toast', async () => {
    const res = await webRetry({ json: async () => ({ postId: 'igNoMediaFailed' }) } as never)
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.code).toBe('media_required')
    expect(body.error).toMatch(/^Instagram requires an image or video/)
    expect(requeueFailedPost).not.toHaveBeenCalled()
  })

  it('an edit that schedules refuses the same way, before anything is written', async () => {
    const res = await webUpdate({ json: async () => ({ postId: 'igNoMedia', status: 'scheduled', scheduledFor: SOON() }) } as never)
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.code).toBe('media_required')
    expect(commitPost).not.toHaveBeenCalled()
  })

  it('a schedule of a YouTube post whose spoken language is a name is refused (#3614)', async () => {
    const res = await webUpdate({ json: async () => ({ postId: 'ytLanguageName', status: 'scheduled', scheduledFor: SOON() }) } as never)
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.code).toBe('invalid_option')
    expect(body.error).toContain('"Arabic" is not a language code YouTube takes')
    expect(commitPost).not.toHaveBeenCalled()
  })

  it('an edit that does not schedule is not checked', async () => {
    const res = await webUpdate({ json: async () => ({ postId: 'igNoMedia', content: { text: 'still no photo' } }) } as never)
    expect(res.status).toBe(200)
  })
})

describe('createCachedLookups', () => {
  it('reads each URL once per request, however many posts share it', async () => {
    const lookups = createCachedLookups()
    const a = await lookups.mediaTypes('ws-1', ['https://cdn.example.com/media/clip1', 'https://cdn.example.com/x'])
    const b = await lookups.mediaTypes('ws-1', ['https://cdn.example.com/media/clip1', 'https://cdn.example.com/x'])
    expect(a).toEqual(new Map([['https://cdn.example.com/media/clip1', 'video']]))
    expect(b).toEqual(a)
    expect(mediaQueries).toEqual([['https://cdn.example.com/media/clip1', 'https://cdn.example.com/x']])
  })
})

it('every guard code is one the agent expects', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const source = require('fs').readFileSync('agent-service/app/analytics/mcp_results.py', 'utf8') as string
  for (const code of DISPATCH_GUARD_CODES) expect([code, source.includes(`"${code}"`)]).toEqual([code, true])
})
