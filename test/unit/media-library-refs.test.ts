/**
 * `resolveMediaRefs` (`src/lib/media/library.ts`): a post's `media` on the
 * API names library items by id or by URL, and a post stores URLs.
 */

let media: Record<string, Record<string, unknown>>
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          if (name !== 'media') throw new Error(`unexpected read of ${name}`)
          return { exists: id in media, data: () => media[id] }
        },
      }),
    }),
  }),
}))

import { isMediaUrl, resolveMediaRefs } from '@/lib/media/library'

const A = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2Fa.png?alt=media'
const B = 'https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fws1%2Fmedia%2Fb.mp4?alt=media'

beforeEach(() => {
  media = { m1: { workspaceId: 'ws1', url: A }, m2: { workspaceId: 'ws1', url: B }, theirs: { workspaceId: 'ws2', url: A }, empty: { workspaceId: 'ws1' } }
})

describe('resolveMediaRefs', () => {
  it('turns ids into their URLs and keeps URLs, in order', async () => {
    expect(await resolveMediaRefs('ws1', ['m2', A, 'm1', 'm2'])).toEqual({ ok: true, urls: [B, A, A, B] })
  })

  it('reads nothing when every reference is a URL', async () => {
    media = {}
    expect(await resolveMediaRefs('ws1', [A, 'http://x/y.png'])).toEqual({ ok: true, urls: [A, 'http://x/y.png'] })
  })

  it("names every id that is not this workspace's library item", async () => {
    expect(await resolveMediaRefs('ws1', ['m1', 'theirs', 'nope', 'empty'])).toEqual({ ok: false, missing: ['theirs', 'nope', 'empty'] })
  })

  it('tells a URL from an id by its scheme', () => {
    expect(isMediaUrl('https://x/y')).toBe(true)
    expect(isMediaUrl('HTTP://x/y')).toBe(true)
    expect(isMediaUrl('m1')).toBe(false)
    expect(isMediaUrl('ftp://x/y')).toBe(false)
  })
})
