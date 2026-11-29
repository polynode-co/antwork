/**
 * The internal `post-media` route and `attachMedia`, the one writer of
 * `content.mediaUrls` for `attach_media`, `add_media` and the upload ticket.
 *
 * The cases in `test/fixtures/post-media-contract.json` run through the route
 * against an in-memory Firestore, and the response plus the writes must equal
 * the committed `expected`. The agent's pytest
 * (`tests/mcp/test_media_writes_via_next.py`) feeds those same responses to
 * the Python tools with the switch on, and runs the same store through the old
 * Firestore helpers with it off: both must give the same tool result. So this
 * file pins the TS, and that one pins the TS to the Python.
 *
 * `POST_MEDIA_CONTRACT_WRITE=1 npx jest internal-post-media` rewrites `expected`.
 */

import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { POST } from '@/app/api/internal/workspace/[workspaceId]/post-media/route'
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth'
import { reportServerError } from '@/lib/server-error-reporting'
import { isWorkspaceStorageUrl } from '@/lib/posts/attach-media'

type Doc = Record<string, unknown>
type Store = { posts: Record<string, Doc>; media: Doc[]; workspaces: Record<string, Doc> }

const FIXTURE_PATH = join(process.cwd(), 'test/fixtures/post-media-contract.json')
const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
  store: Store
  cases: Array<{
    name: string
    workspaceId: string
    request: { postIds: string[]; mediaUrls: string[]; mode: string; actorId: string }
    expected?: { status: number; body: unknown; writes: Record<string, { mediaUrls: string[]; updatedBy: string }> }
  }>
}

// ---------------------------------------------------------------------------
// In-memory Firestore: the calls attachMedia, getMediaTypesByUrl and
// isWorkspaceMember make, nothing more.
// ---------------------------------------------------------------------------

const SERVER_TIMESTAMP = { __op: 'serverTimestamp' }

/** `{__timestamp: iso}` in the fixture becomes an admin-SDK-like Timestamp. */
function hydrate(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(hydrate)
  if (value && typeof value === 'object') {
    const iso = (value as { __timestamp?: string }).__timestamp
    if (typeof iso === 'string') {
      const micros = Number((iso.match(/\.(\d+)Z$/)?.[1] ?? '').padEnd(6, '0').slice(0, 6) || 0)
      const date = new Date(iso)
      return { toDate: () => date, nanoseconds: micros * 1000 }
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hydrate(v)]))
  }
  return value
}

let store: Store
let failUpdatesFor: Set<string>

function makeQuery(rows: Array<[string, Doc]>, filters: Array<[string, string, unknown]>) {
  return {
    where: (field: string, op: string, value: unknown) => makeQuery(rows, [...filters, [field, op, value]]),
    get: async () => {
      const match = rows.filter(([, d]) =>
        filters.every(([f, op, v]) => (op === 'in' ? (v as unknown[]).includes(d[f]) : d[f] === v))
      )
      match.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      return { docs: match.map(([id, d]) => ({ id, data: () => hydrate(d) as Doc })) }
    },
  }
}

const db = {
  collection: (name: string) => {
    if (name === 'posts') {
      return {
        doc: (id: string) => ({
          get: async () => ({ exists: id in store.posts, id, data: () => hydrate(store.posts[id]) as Doc }),
          update: async (fields: Doc) => {
            if (failUpdatesFor.has(id)) throw new Error('DEADLINE_EXCEEDED')
            const post = store.posts[id]
            for (const [key, value] of Object.entries(fields)) {
              if (key === 'content.mediaUrls') {
                const content = (post.content ?? {}) as { mediaUrls?: string[] }
                const op = value as { __op?: string; values?: string[] }
                const current = content.mediaUrls ?? []
                content.mediaUrls =
                  op.__op === 'arrayUnion'
                    ? [...current, ...op.values!.filter((u, i, all) => !current.includes(u) && all.indexOf(u) === i)]
                    : (value as string[])
                post.content = content
              } else {
                post[key] = value
              }
            }
          },
        }),
        where: (f: string, op: string, v: unknown) => makeQuery(Object.entries(store.posts), [[f, op, v]]),
      }
    }
    if (name === 'media') {
      return { where: (f: string, op: string, v: unknown) => makeQuery(store.media.map((m) => [m.id as string, m]), [[f, op, v]]) }
    }
    if (name === 'workspaces') {
      return {
        doc: (id: string) => ({
          get: async () => ({ exists: id in store.workspaces, data: () => store.workspaces[id] }),
        }),
      }
    }
    throw new Error(`unexpected collection ${name}`)
  },
}

// Storage: every object exists unless its path is in `missingObjects` (#3601).
let missingObjects: Set<string>
let storageDown: boolean
const bucket = {
  file: (path: string) => ({
    exists: async () => {
      if (storageDown) throw new Error('UNAVAILABLE')
      return [!missingObjects.has(path)]
    },
  }),
}

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => db), getAdminStorage: jest.fn(() => ({ bucket: () => bucket })) }))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    arrayUnion: (...values: unknown[]) => ({ __op: 'arrayUnion', values }),
    serverTimestamp: () => SERVER_TIMESTAMP,
  },
}))
// An id that is not a post may be an idea's (#2945); none of the fixture's are.
jest.mock('@/lib/ideas/ideas', () => ({ setIdeaMedia: jest.fn(async () => null) }))
jest.mock('@/lib/oidc-auth', () => ({ verifyGoogleOidcRequest: jest.fn(async () => true) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

const call = (workspaceId: string, body: unknown) =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body } as any,
    { params: Promise.resolve({ workspaceId }) }
  )

function freshStore(): Store {
  return JSON.parse(JSON.stringify(fixture.store)) as Store
}

/** The post fields a case changed, keyed by post id. */
function writesSince(before: Store): Record<string, { mediaUrls: string[]; updatedBy: string }> {
  const out: Record<string, { mediaUrls: string[]; updatedBy: string }> = {}
  for (const [id, post] of Object.entries(store.posts)) {
    if (post.updatedAt === SERVER_TIMESTAMP) {
      expect(before.posts[id].updatedAt).toBeUndefined()
      out[id] = {
        mediaUrls: ((post.content as { mediaUrls?: string[] }).mediaUrls ?? []),
        updatedBy: post.updatedBy as string,
      }
    }
  }
  return out
}

beforeEach(() => {
  jest.clearAllMocks()
  store = freshStore()
  failUpdatesFor = new Set()
  missingObjects = new Set()
  storageDown = false
})

describe('post-media contract fixture', () => {
  const write = process.env.POST_MEDIA_CONTRACT_WRITE === '1'

  afterAll(() => {
    if (write) writeFileSync(FIXTURE_PATH, `${JSON.stringify(fixture, null, 2)}\n`)
  })

  it.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_name, c) => {
    const before = freshStore()
    const res = await call(c.workspaceId, c.request)
    const actual = { status: res.status, body: await res.json(), writes: writesSince(before) }
    if (write) c.expected = actual
    expect(actual).toEqual(c.expected)
  })
})

describe('POST /api/internal/workspace/[workspaceId]/post-media', () => {
  const S_JPG = 'https://firebasestorage.googleapis.com/v0/b/antwork-app-dev-01.appspot.com/o/workspaces%2Fws1%2Fmedia%2Fa.jpg?alt=media&token=t1'
  const S_MP4 = 'https://firebasestorage.googleapis.com/v0/b/antwork-app-dev-01.appspot.com/o/workspaces%2Fws1%2Fmedia%2Fv.mp4?alt=media&token=t2'

  it('is 401 without an OIDC token, and writes nothing', async () => {
    ;(verifyGoogleOidcRequest as jest.Mock).mockResolvedValueOnce(false)
    const res = await call('ws1', { postIds: ['p_x'], mediaUrls: [S_MP4], mode: 'append', actorId: 'u1' })
    expect(res.status).toBe(401)
    expect(store.posts.p_x.updatedAt).toBeUndefined()
  })

  it('is 403 when the actor is not in the workspace', async () => {
    const res = await call('ws2', { postIds: ['p_other'], mediaUrls: [S_MP4], mode: 'append', actorId: 'u1' })
    expect(res.status).toBe(403)
    expect(store.posts.p_other.updatedAt).toBeUndefined()
  })

  it('is 403 for a workspace that does not exist', async () => {
    const res = await call('ws-nope', { postIds: ['p_x'], mediaUrls: [S_MP4], mode: 'append', actorId: 'u1' })
    expect(res.status).toBe(403)
  })

  it.each([
    ['no post ids', { postIds: [], mediaUrls: [S_JPG], mode: 'append', actorId: 'u1' }],
    ['post ids not strings', { postIds: [1], mediaUrls: [S_JPG], mode: 'append', actorId: 'u1' }],
    ['media urls missing', { postIds: ['p_x'], mode: 'append', actorId: 'u1' }],
    ['unknown mode', { postIds: ['p_x'], mediaUrls: [S_JPG], mode: 'prepend', actorId: 'u1' }],
    ['no actor', { postIds: ['p_x'], mediaUrls: [S_JPG], mode: 'append' }],
    ['replace on two posts', { postIds: ['p_x', 'p_tt'], mediaUrls: [S_JPG], mode: 'replace', actorId: 'u1' }],
  ])('refuses %s with invalid_arguments', async (_label, body) => {
    const res = await call('ws1', body)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('invalid_arguments')
  })

  it('refuses more than 20 posts with too_many_posts', async () => {
    const postIds = Array.from({ length: 21 }, (_, i) => `p${i}`)
    const res = await call('ws1', { postIds, mediaUrls: [S_JPG], mode: 'append', actorId: 'u1' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'too_many_posts', message: 'One call attaches to at most 20 posts.' })
  })

  it('appends without dropping what is on the post, and replace sets the exact list', async () => {
    await call('ws1', { postIds: ['p_x'], mediaUrls: [S_MP4, S_JPG], mode: 'append', actorId: 'u1' })
    expect((store.posts.p_x.content as { mediaUrls: string[] }).mediaUrls).toEqual([S_JPG, S_MP4])

    store.workspaces.ws1.members = ['u1', 'u3']
    await call('ws1', { postIds: ['p_x'], mediaUrls: [S_MP4], mode: 'replace', actorId: 'u3' })
    expect((store.posts.p_x.content as { mediaUrls: string[] }).mediaUrls).toEqual([S_MP4])
    expect(store.posts.p_x.updatedBy).toBe('u3')
  })

  // #3601: a well-formed link to this workspace's storage for a file that is
  // not there was saved, and only the publisher's `file.exists()` found it.
  it('replace refuses a workspace storage link whose file is not stored, naming it, and writes nothing', async () => {
    const GONE = 'https://firebasestorage.googleapis.com/v0/b/antwork-app-dev-01.appspot.com/o/workspaces%2Fws1%2Fmedia%2Fshort-9.mp4?alt=media&token=t9'
    missingObjects.add('workspaces/ws1/media/short-9.mp4')
    const res = await call('ws1', { postIds: ['p_x'], mediaUrls: [GONE], mode: 'replace', actorId: 'u1' })
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body).toMatchObject({ error: 'media_not_in_library', notInLibrary: [GONE] })
    expect(body.message).toContain(`No file is stored at ${GONE}`)
    expect(body.message).toContain('list_media')
    expect(store.posts.p_x.updatedAt).toBeUndefined()
  })

  it('replace accepts a stored workspace file that is not a library record', async () => {
    const STORED = 'https://firebasestorage.googleapis.com/v0/b/antwork-app-dev-01.appspot.com/o/workspaces%2Fws1%2Fmedia%2Fshort-10.mp4?alt=media&token=t10'
    const res = await call('ws1', { postIds: ['p_x'], mediaUrls: [STORED], mode: 'replace', actorId: 'u1' })
    expect(res.status).toBe(200)
    expect((store.posts.p_x.content as { mediaUrls: string[] }).mediaUrls).toEqual([STORED])
  })

  it('a storage error accepts the link: the publisher still checks', async () => {
    storageDown = true
    const res = await call('ws1', { postIds: ['p_x'], mediaUrls: [S_MP4], mode: 'replace', actorId: 'u1' })
    expect(res.status).toBe(200)
    expect((store.posts.p_x.content as { mediaUrls: string[] }).mediaUrls).toEqual([S_MP4])
  })

  it('a failed write fails that target alone and files one $exception without ids in its scope', async () => {
    failUpdatesFor.add('p_tt')
    const res = await call('ws1', { postIds: ['p_tt', 'p_x'], mediaUrls: [S_MP4], mode: 'append', actorId: 'u1' })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.attached).toEqual(['p_x'])
    expect(body.notAttached).toEqual([
      {
        postId: 'p_tt',
        reason: 'attach_failed',
        message: 'Saving the attachment failed. `add_media(media_urls=[...])` can retry it.',
      },
    ])
    expect(reportServerError).toHaveBeenCalledTimes(1)
    expect((reportServerError as jest.Mock).mock.calls[0][1]).toBe('posts.attach_media')
  })

  it('an unexpected failure is a 500 through serverErrorResponse', async () => {
    const res = await POST(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { json: async () => { throw new Error('bad json') } } as any,
      { params: Promise.resolve({ workspaceId: 'ws1' }) }
    )
    expect(res.status).toBe(500)
  })

  it('the fixture covers each refusal, a lone failing target, both modes and the originality warning', () => {
    const byName = Object.fromEntries(fixture.cases.map((c) => [c.name, c.expected!]))
    expect(byName.replace_outside_refused.status).toBe(400)
    expect(byName.replace_outside_refused.body).toMatchObject({ error: 'media_not_in_library' })
    expect(byName.replace_outside_refused.writes).toEqual({})
    expect((byName.replace_published.body as { notAttached: Array<{ reason: string }> }).notAttached[0].reason).toBe(
      'post_already_published'
    )
    expect((byName.append_each_target_alone.body as { attached: string[] }).attached).toEqual(['p_x', 'p_tt'])
    expect(byName.replace_instagram_reuse.body).toMatchObject({
      originalityWarning: { reusedIn: [{ id: 'p_ig_old' }, { id: 'p_ig_pub' }] },
    })
  })
})

describe('isWorkspaceStorageUrl', () => {
  const FB = 'https://firebasestorage.googleapis.com/v0/b/bucket/o/'

  it.each([
    [`${FB}workspaces%2Fws1%2Fa.jpg?alt=media`, true],
    [`HTTPS://FirebaseStorage.GoogleApis.com/v0/b/bucket/o/workspaces%2Fws1%2Fa.jpg`, true],
    [` \thttps://firebasestorage.googleapis.com:443/v0/b/bucket/o/workspaces%2Fws1%2Fa.jpg`, true],
    [`${FB}workspaces%2Fws2%2Fa.jpg`, false],
    [`${FB}workspaces/ws2/../ws1/a.jpg`, false],
    [`${FB}workspaces%2Fws1`, false],
    ['http://firebasestorage.googleapis.com/v0/b/bucket/o/workspaces%2Fws1%2Fa.jpg', false],
    ['https://evil.example/v0/b/bucket/o/workspaces%2Fws1%2Fa.jpg', false],
    ['https://firebasestorage.googleapis.com.evil.example/o/workspaces%2Fws1%2Fa.jpg', false],
    ['https://user@firebasestorage.googleapis.com/o/workspaces%2Fws1%2Fa.jpg', true],
    ['https://[::1/o/workspaces%2Fws1%2Fa.jpg', false],
    ['not a url', false],
  ])('%s -> %s', (url, expected) => {
    expect(isWorkspaceStorageUrl(url, 'ws1')).toBe(expected)
  })
})
