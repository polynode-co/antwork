/**
 * An Instagram Reel whose cover (`coverUrl`) is a video is refused at draft
 * and dispatch time (#3342): Instagram fails the whole container with only
 * "couldn't process this video" when `cover_url` is the Reel's own MP4.
 */
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}), getAdminStorage: () => ({}) }))

import { instagramReelCoverProblem } from '@/lib/platforms/instagram/reel-cover'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { assessPost } from '@/lib/posts/post-readiness'

// A library URL as Firebase serves it: the extension is percent-encoded after `/o/`.
const VIDEO =
  'https://firebasestorage.googleapis.com/v0/b/bucket/o/workspaces%2Fws1%2Fmedia%2Fupload-1-abc.mp4?alt=media&token=t'
const IMAGE =
  'https://firebasestorage.googleapis.com/v0/b/bucket/o/workspaces%2Fws1%2Fmedia%2Fcover.jpg?alt=media&token=t'

const reel = (settings: Record<string, unknown>) => ({
  platform: 'instagram',
  accountId: 'acc1',
  content: { text: 'New drop', mediaUrls: [VIDEO] },
  platformMetadata: { acc1: { publishType: 'timeline', ...settings } },
})

const lookups = () => ({
  mediaTypes: async () => new Map<string, string>(),
  mediaDurations: async () => new Map<string, number>(),
})

describe('instagramReelCoverProblem', () => {
  it('refuses a video or a document as the cover, with advice', () => {
    expect(instagramReelCoverProblem({ ...reel({ coverUrl: VIDEO }), id: 'p1' })).toMatchObject({
      error: 'unsupported_media',
      platform: 'instagram',
      setting: 'coverUrl',
      coverUrl: VIDEO,
      postId: 'p1',
      howToFix: expect.stringContaining('JPEG or PNG'),
    })
    expect(instagramReelCoverProblem(reel({ coverUrl: 'https://x.test/cover.pdf' }))).toMatchObject({ setting: 'coverUrl' })
  })

  it('lets an image, an extensionless URL, no cover and a story through', () => {
    expect(instagramReelCoverProblem(reel({ coverUrl: IMAGE }))).toBeNull()
    expect(instagramReelCoverProblem(reel({ coverUrl: 'https://cdn.example.com/covers/123' }))).toBeNull()
    expect(instagramReelCoverProblem(reel({}))).toBeNull()
    expect(instagramReelCoverProblem(reel({ coverUrl: '  ' }))).toBeNull()
    expect(instagramReelCoverProblem(reel({ coverUrl: VIDEO, publishType: 'story' }))).toBeNull()
  })

  it('is Instagram only, and reads the post\'s own account', () => {
    expect(instagramReelCoverProblem({ ...reel({ coverUrl: VIDEO }), platform: 'facebook' })).toBeNull()
    expect(instagramReelCoverProblem({ ...reel({ coverUrl: VIDEO }), accountId: 'other' })).toBeNull()
  })
})

describe('the dispatch guard and the draft', () => {
  it('refuses the schedule or publish, with the settings link', async () => {
    const refusal = await dispatchRefusal('p1', reel({ coverUrl: VIDEO }), 'ws1', lookups())
    expect(refusal).toMatchObject({ error: 'unsupported_media', setting: 'coverUrl' })
    expect(String(refusal?.settingsUrl)).toContain('/workspace/ws1/')
    expect(await dispatchRefusal('p1', reel({ coverUrl: IMAGE }), 'ws1', lookups())).toBeNull()
  })

  it('is heard by the draft, as a blocker', async () => {
    const draft = await assessPost(
      { ...reel({ coverUrl: VIDEO }), id: 'p1', workspaceId: 'ws1', text: 'New drop', mediaUrls: [VIDEO] },
      { phase: 'draft', lookups: lookups() }
    )
    expect(draft.publishBlocker).toMatchObject({ error: 'unsupported_media', setting: 'coverUrl' })
    expect(draft.blocked).toBe(true)
  })
})
