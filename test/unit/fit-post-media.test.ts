/**
 * `fitPostMedia`, behind `add_media(fit=…)`: a post's images outside its
 * platform's ratio are swapped, in place, for fitted library copies; the
 * originals stay. Real sharp; Firestore, Storage and the writer are fakes.
 */

import sharp from 'sharp'

type Doc = Record<string, unknown>

const url = (name: string) => `https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2F${name}?alt=media&token=t`
const TALL = url('tall.png')
const OK = url('ok.png')
const CLIP = url('clip.mp4')
const OUTSIDE = 'https://cdn.example.com/x.png'

let posts: Record<string, Doc>
let files: Record<string, Buffer>
/** Runs as each image's fit starts (its metadata read). */
let onRead: (() => Promise<void>) | undefined
const stored: Array<{ contentType: string; prefix: string; data: Buffer }> = []
const registered: Doc[] = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: (id: string) => ({ get: async () => ({ exists: id in posts, data: () => posts[id] }) }) }),
  }),
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        getMetadata: async () => {
          await onRead?.()
          return [{ size: files[path]?.length ?? 0 }]
        },
        download: async () => {
          if (!files[path]) throw new Error('No such object')
          return [files[path]]
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/media/ingest-url', () => ({
  storeBytes: jest.fn(async (_wid: string, data: Buffer, contentType: string, prefix: string) => {
    stored.push({ contentType, prefix, data })
    return url(`${prefix}-${stored.length}.jpg`)
  }),
}))
jest.mock('@/lib/media/library', () => ({
  registerMedia: jest.fn(async (doc: Doc) => {
    registered.push(doc)
    return `fit${registered.length}`
  }),
}))
jest.mock('@/lib/media/storage-limit', () => ({ checkMediaStorage: jest.fn(async () => ({ ok: true })) }))
jest.mock('@/lib/media/media-types', () => ({
  ...jest.requireActual('@/lib/media/media-types'),
  getMediaTypesByUrl: jest.fn(async () => new Map()),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/posts/attach-media', () => ({
  ...jest.requireActual('@/lib/posts/attach-media'),
  attachMedia: jest.fn(async (input: { postIds: string[] }) => ({
    ok: true,
    attached: input.postIds,
    notAttached: [],
    publishBlockers: {},
  })),
}))

import { attachMedia } from '@/lib/posts/attach-media'
import { checkMediaStorage } from '@/lib/media/storage-limit'
import { fitMediaList, fitPostMedia } from '@/lib/posts/fit-post-media'
import { imageRatioRange } from '@/lib/platforms/common/media-file-rules'

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 10, g: 120, b: 200 } } }).png().toBuffer()

const post = (platform: string, mediaUrls: string[], extra: Doc = {}): Doc => ({
  workspaceId: 'ws1',
  platform,
  accountId: 'acc1',
  status: 'draft',
  content: { text: 'hi', mediaUrls },
  platformMetadata: {},
  ...extra,
})

const fit = (postIds: string[], mode: 'crop' | 'pad' = 'crop', addUrls?: string[]) =>
  fitPostMedia({ workspaceId: 'ws1', actorId: 'u1', postIds, mode, addUrls })

beforeEach(async () => {
  stored.length = 0
  registered.length = 0
  jest.clearAllMocks()
  ;(attachMedia as jest.Mock).mockImplementation(async (input: { postIds: string[] }) => ({
    ok: true,
    attached: input.postIds,
    notAttached: [],
    publishBlockers: {},
  }))
  ;(checkMediaStorage as jest.Mock).mockImplementation(async () => ({ ok: true }))
  onRead = undefined
  files = { 'workspaces/ws1/media/tall.png': await png(1080, 1920), 'workspaces/ws1/media/ok.png': await png(1080, 1350) }
  posts = {}
})

describe('fitPostMedia', () => {
  it('swaps the too-tall image for a 4:5 crop in place, keeping the rest and the original', async () => {
    posts.ig = post('instagram', [OK, TALL, CLIP])
    const out = await fit(['ig'])
    expect(out).toMatchObject({ ok: true, attached: ['ig'], fitNotes: [] })
    if (!out.ok) throw new Error('refused')
    expect(out.fitted).toEqual([{ postId: 'ig', from: TALL, url: url('fit-crop-1.jpg'), mediaId: 'fit1', width: 1080, height: 1350 }])
    expect(attachMedia).toHaveBeenCalledWith({
      postIds: ['ig'],
      urls: [OK, url('fit-crop-1.jpg'), CLIP],
      mode: 'replace',
      actorId: 'u1',
      workspaceId: 'ws1',
    })
    expect(stored[0]).toMatchObject({ contentType: 'image/jpeg', prefix: 'fit-crop' })
    expect(registered[0]).toMatchObject({ workspaceId: 'ws1', type: 'image', name: 'tall (cropped to 4:5 to 1.91:1).jpg' })
  })

  it('appends the files this call adds, fitted, and fits one file once for several posts', async () => {
    posts.a = post('instagram', [OK])
    posts.b = post('instagram', [])
    const out = await fit(['a', 'b'], 'pad', [TALL])
    if (!out.ok) throw new Error('refused')
    expect(stored).toHaveLength(1)
    expect(out.fitted.map((f) => [f.postId, f.url])).toEqual([
      ['a', url('fit-pad-1.jpg')],
      ['b', url('fit-pad-1.jpg')],
    ])
    expect((attachMedia as jest.Mock).mock.calls.map((c) => c[0].urls)).toEqual([[OK, url('fit-pad-1.jpg')], [url('fit-pad-1.jpg')]])
  })

  it('writes nothing when every image already fits', async () => {
    posts.ig = post('instagram', [OK])
    const out = await fit(['ig'])
    expect(out).toMatchObject({ ok: true, attached: [], fitted: [] })
    expect(attachMedia).not.toHaveBeenCalled()
  })

  it('fits nothing on a platform or story without a ratio rule, but still appends', async () => {
    posts.li = post('linkedin', [TALL])
    posts.story = post('instagram', [TALL], { platformMetadata: { acc1: { publishType: 'story' } } })
    const out = await fit(['li', 'story'], 'crop', [OK])
    if (!out.ok) throw new Error('refused')
    expect(out.fitted).toEqual([])
    expect(out.fitNotes.map((n) => [n.postId, n.reason])).toEqual([
      ['li', 'no_ratio_rule'],
      ['story', 'no_ratio_rule'],
    ])
    expect((attachMedia as jest.Mock).mock.calls.map((c) => [c[0].postIds, c[0].urls, c[0].mode])).toEqual([
      [['li'], [OK], 'append'],
      [['story'], [OK], 'append'],
    ])
  })

  it('hands a post it cannot write to to attachMedia, which names why', async () => {
    posts.pub = post('instagram', [TALL], { status: 'published' })
    await fit(['pub', 'gone'])
    expect((attachMedia as jest.Mock).mock.calls.map((c) => c[0].postIds)).toEqual([['pub'], ['gone']])
    expect(stored).toEqual([])
  })

  it('leaves an image outside storage, an unreadable one, or one past the storage plan as it was', async () => {
    posts.ig = post('instagram', [OUTSIDE, url('missing.png')])
    const out = await fit(['ig'])
    if (!out.ok) throw new Error('refused')
    expect(out.fitNotes.map((n) => n.reason)).toEqual(['not_in_storage', 'unreadable'])

    ;(checkMediaStorage as jest.Mock).mockResolvedValueOnce({ ok: false, refusal: { userMessage: 'Storage is full.' } })
    posts.ig = post('instagram', [TALL])
    const full = await fit(['ig'])
    expect(full).toMatchObject({ ok: true, fitted: [], fitNotes: [{ postId: 'ig', reason: 'storage_limit_reached', message: 'Storage is full.' }] })
    expect(attachMedia).not.toHaveBeenCalled()
  })

  it('drops the fitted entries of a post whose new list the writer refused', async () => {
    posts.ig = post('instagram', [TALL], { status: 'scheduled' })
    ;(attachMedia as jest.Mock).mockResolvedValueOnce({
      ok: true,
      attached: [],
      notAttached: [{ postId: 'ig', reason: 'publish_blocked', message: 'No.' }],
      publishBlockers: {},
    })
    const out = await fit(['ig'])
    expect(out).toMatchObject({ ok: true, fitted: [], notAttached: [{ postId: 'ig', reason: 'publish_blocked' }] })
  })

  it('writes several posts side by side, answering in postIds order', async () => {
    const ids = Array.from({ length: 8 }, (_, i) => `p${i}`)
    for (const id of ids) posts[id] = post('instagram', [TALL])
    let inFlight = 0
    let most = 0
    ;(attachMedia as jest.Mock).mockImplementation(async (input: { postIds: string[] }) => {
      inFlight++
      most = Math.max(most, inFlight)
      // The later posts finish first, so the answer's order is not the writes'.
      await new Promise((resolve) => setTimeout(resolve, 40 - Number(input.postIds[0].slice(1)) * 4))
      inFlight--
      return { ok: true, attached: input.postIds, notAttached: [], publishBlockers: {} }
    })
    const out = await fit(ids)
    if (!out.ok) throw new Error('refused')
    expect(most).toBe(8)
    expect(out.attached).toEqual(ids)
    expect(out.fitted.map((f) => f.postId)).toEqual(ids)
    expect(stored).toHaveLength(1)
  })

  it('fits at most four images at once across every post of the call', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `tall${i}.png`)
    for (const name of names) files[`workspaces/ws1/media/${name}`] = files['workspaces/ws1/media/tall.png']
    names.forEach((name, i) => (posts[`p${i}`] = post('instagram', [url(name)])))
    let inFlight = 0
    let most = 0
    onRead = async () => {
      inFlight++
      most = Math.max(most, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 20))
      inFlight--
    }
    const out = await fit(names.map((_, i) => `p${i}`), 'pad')
    if (!out.ok) throw new Error('refused')
    expect(out.fitted).toHaveLength(10)
    expect(most).toBe(4)
  })

  it('answers the first whole-request refusal in postIds order', async () => {
    posts.a = post('instagram', [TALL])
    posts.b = post('instagram', [TALL])
    ;(attachMedia as jest.Mock).mockImplementation(async (input: { postIds: string[] }) =>
      input.postIds[0] === 'b'
        ? { ok: false, refusal: { error: 'media_not_in_library', message: 'No.', notInLibrary: [] } }
        : { ok: true, attached: input.postIds, notAttached: [], publishBlockers: {} }
    )
    expect(await fit(['a', 'b'])).toEqual({ ok: false, refusal: { error: 'media_not_in_library', message: 'No.', notInLibrary: [] } })
  })
})

describe('fitMediaList (the composer route)', () => {
  it('answers the list with refused images swapped, in order, and writes no post', async () => {
    const range = imageRatioRange('instagram')!
    const out = await fitMediaList({ workspaceId: 'ws1', actorId: 'u1', mode: 'crop' }, [OK, TALL, CLIP, OUTSIDE], range)
    expect(out.list).toEqual([OK, url('fit-crop-1.jpg'), CLIP, OUTSIDE])
    expect(out.fitted).toEqual([{ from: TALL, url: url('fit-crop-1.jpg'), mediaId: 'fit1', width: 1080, height: 1350 }])
    expect(out.fitNotes).toEqual([expect.objectContaining({ url: OUTSIDE, reason: 'not_in_storage' })])
    expect(attachMedia).not.toHaveBeenCalled()
  })
})
