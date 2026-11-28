/**
 * `attachMedia` on a post already committed to go out, and the file checks on
 * a draft (`mediaFileBlocker`).
 *
 * On 2026-11-05 a carousel was scheduled with one 1080 x 1350 image, then a
 * 500 x 249 image was put on it with `attach_media`. The dispatch guards had
 * run at schedule time on the old list only, so Instagram refused the post at
 * 23:00 ("The aspect ratio is not supported"). A scheduled post's new list now
 * has to pass the guards before it is saved; a draft's is saved and flagged.
 */

type Doc = Record<string, unknown>

const OK = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2Fok.png?alt=media&token=t'
const WIDE = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2Fwide.jpg?alt=media&token=t'

let posts: Record<string, Doc>
const writes: Array<[string, Doc]> = []

const db = {
  collection: (name: string) => {
    if (name === 'posts') {
      return {
        doc: (id: string) => ({
          get: async () => ({ exists: id in posts, id, data: () => posts[id] }),
          update: async (fields: Doc) => {
            writes.push([id, fields])
          },
        }),
        where: () => ({ where: () => ({ get: async () => ({ docs: [] }) }), get: async () => ({ docs: [] }) }),
      }
    }
    if (name === 'media') {
      // Both files are in the library, so `replace` accepts them.
      const docs = [OK, WIDE].map((url, i) => ({ id: `m${i}`, data: () => ({ url, workspaceId: 'ws1', type: 'image' }) }))
      const q = { where: () => q, get: async () => ({ docs }) }
      return q
    }
    throw new Error(`unexpected collection ${name}`)
  },
}

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => db) }))
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    arrayUnion: (...values: unknown[]) => ({ __op: 'arrayUnion', values }),
    serverTimestamp: () => ({ __op: 'serverTimestamp' }),
  },
  Timestamp: { fromDate: (d: Date) => d },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/media/media-facts', () => ({
  getMediaFactsByUrl: jest.fn(async (urls: string[]) => {
    const sizes: Record<string, [number, number]> = { [OK]: [1080, 1350], [WIDE]: [500, 249] }
    return new Map(
      urls.filter((u) => sizes[u]).map((u) => [u, { sizeBytes: 1000, width: sizes[u][0], height: sizes[u][1], fps: null }])
    )
  }),
}))

import { attachMedia } from '@/lib/posts/attach-media'

const instagramPost = (status: string): Doc => ({
  workspaceId: 'ws1',
  platform: 'instagram',
  accountId: 'acc_ig',
  status,
  content: { text: 'Example post', mediaUrls: [OK] },
  platformMetadata: {},
})

beforeEach(() => {
  writes.length = 0
  posts = {
    sched: instagramPost('scheduled'),
    held: instagramPost('pending_approval'),
    draft: instagramPost('draft'),
  }
})

const attach = (postIds: string[], urls: string[], mode: 'append' | 'replace') =>
  attachMedia({ postIds, urls, mode, actorId: 'u1', workspaceId: 'ws1' })

describe('attachMedia on a committed post', () => {
  it.each(['sched', 'held'])('refuses a too-wide Instagram image on a %s post and writes nothing', async (postId) => {
    const outcome = await attach([postId], [OK, WIDE], 'replace')
    expect(outcome).toMatchObject({
      ok: true,
      attached: [],
      notAttached: [
        {
          postId,
          reason: 'publish_blocked',
          refusal: { error: 'image_aspect_ratio', width: 500, height: 249, mediaUrl: WIDE },
        },
      ],
    })
    expect(writes).toEqual([])
  })

  it('an append is checked on the list it would leave', async () => {
    const outcome = await attach(['sched'], [WIDE], 'append')
    expect(outcome).toMatchObject({ notAttached: [{ reason: 'publish_blocked' }] })
    expect(writes).toEqual([])
  })

  it('a file that fits is attached to a scheduled post', async () => {
    const outcome = await attach(['sched'], [OK], 'replace')
    expect(outcome).toMatchObject({ ok: true, attached: ['sched'], notAttached: [], publishBlockers: {} })
    expect(writes).toHaveLength(1)
  })

  it('a story takes any aspect ratio', async () => {
    posts.sched.platformMetadata = { acc_ig: { publishType: 'story' } }
    posts.sched.content = { text: 'Story', mediaUrls: [] }
    const outcome = await attach(['sched'], [WIDE], 'replace')
    expect(outcome).toMatchObject({ attached: ['sched'], notAttached: [] })
  })
})

describe('attachMedia on a draft', () => {
  it('attaches the file and flags what the platform would refuse', async () => {
    const outcome = await attach(['draft'], [OK, WIDE], 'replace')
    expect(outcome).toMatchObject({
      ok: true,
      attached: ['draft'],
      publishBlockers: { draft: { error: 'image_aspect_ratio', width: 500, height: 249 } },
    })
    expect(writes).toHaveLength(1)
  })
})

describe('refusals that stop a retry loop (2026-11-09 intent report)', () => {
  it('an empty list on a scheduled Instagram post says to pass the new file in the same call', async () => {
    const outcome = await attach(['sched'], [], 'replace')
    expect(outcome).toMatchObject({
      notAttached: [{ reason: 'publish_blocked', refusal: { error: 'media_required' } }],
    })
    if (!('notAttached' in outcome)) throw new Error('unreachable')
    expect(String(outcome.notAttached[0].refusal?.nextStep)).toMatch(/same call/)
    expect(writes).toEqual([])
  })

  it('a too-wide image names its ratio, the allowed range and that there is no crop tool', async () => {
    const outcome = await attach(['sched'], [WIDE], 'replace')
    if (!('notAttached' in outcome)) throw new Error('unreachable')
    const refusal = outcome.notAttached[0].refusal ?? {}
    expect(refusal).toMatchObject({ error: 'image_aspect_ratio', ratio: 2.01, allowedRatio: '4:5 to 1.91:1' })
    expect(String(refusal.nextStep)).toMatch(/no crop tool/)
  })
})

describe('a ChatGPT send held for its image (#3555)', () => {
  it('runs the held send once the file is on the post, and answers what happened', async () => {
    const release = jest.fn(async () => ({ postId: 'waiting', sent: true, status: 'publishing', scheduledFor: 'x', message: 'publishing' }))
    jest.doMock('@/lib/posts/awaiting-media', () => ({ releaseAwaitingMedia: release }))
    posts.waiting = { ...instagramPost('draft'), content: { text: 'hi', mediaUrls: [] }, awaitingMedia: { action: 'publish' } }
    const outcome = await attachMedia({ postIds: ['waiting', 'draft'], urls: [OK], mode: 'append', actorId: 'u1', workspaceId: 'ws1' })
    expect(outcome.ok && outcome.awaitingSend).toEqual([expect.objectContaining({ postId: 'waiting', sent: true })])
    // A draft nobody sent is only given the file.
    expect(release).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledWith({ postId: 'waiting', workspaceId: 'ws1' })
  })
})
