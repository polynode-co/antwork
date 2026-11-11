/**
 * A draft saved with an image its platform refuses for its ratio says so when
 * it is created, naming the platform, instead of at schedule time (#2694),
 * when publish_post / schedule_post would otherwise be the first to refuse it
 * as `image_aspect_ratio`.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('lookups are injected');
  },
}))

import { assessPost, type MediaLookups } from '@/lib/posts/post-readiness'
import type { MediaFacts } from '@/lib/platforms/common/media-file-rules'

const TALL = 'https://firebasestorage.googleapis.com/v0/b/x/o/tall.jpg'
const PORTRAIT = 'https://firebasestorage.googleapis.com/v0/b/x/o/portrait.jpg'

const SIZES: Record<string, [number, number]> = {
  [TALL]: [1080, 1920], // 9:16, outside Instagram feed's 4:5 to 1.91:1
  [PORTRAIT]: [1080, 1350], // exactly 4:5
}

function lookups(): MediaLookups & { factReads: number } {
  const state = {
    factReads: 0,
    mediaTypes: async () => new Map<string, string>(),
    mediaDurations: async () => new Map<string, number>(),
    mediaFacts: async (urls: string[]) => {
      state.factReads += 1
      const out = new Map<string, MediaFacts>()
      for (const u of urls) {
        const [width, height] = SIZES[u]
        out.set(u, { sizeBytes: 500_000, width, height, fps: null })
      }
      return out
    },
  }
  return state
}

const draft = (platform: string, mediaUrls: string[], platformMetadata?: unknown) =>
  ({ id: 'p1', workspaceId: 'w1', platform, accountId: 'a1', text: 'Hello', mediaUrls, platformMetadata })

describe('draft assessment: image ratio', () => {
  it('an Instagram feed draft with a 9:16 image carries the refusal the send would give, and is blocked', async () => {
    const result = await assessPost(draft('instagram', [TALL]), { phase: 'draft', workspaceId: 'w1', lookups: lookups() })
    expect(result.publishBlocker).toMatchObject({
      error: 'image_aspect_ratio',
      platform: 'instagram',
      mediaUrl: TALL,
      width: 1080,
      height: 1920,
      allowedRatio: '4:5 to 1.91:1',
    })
    expect(result.blocked).toBe(true)
  })

  it('the same image on Facebook is fine, and no file is read for a platform without a rule', async () => {
    const l = lookups()
    const result = await assessPost(draft('facebook', [TALL]), { phase: 'draft', workspaceId: 'w1', lookups: l })
    expect(result.publishBlocker).toBeUndefined()
    expect(result.blocked).toBe(false)
    expect(l.factReads).toBe(0)
  })

  it('an Instagram story takes any ratio', async () => {
    const story = { a1: { publishType: 'story' } }
    const result = await assessPost(draft('instagram', [TALL], story), { phase: 'draft', workspaceId: 'w1', lookups: lookups() })
    expect(result.publishBlocker).toBeUndefined()
  })

  it('a 4:5 image passes', async () => {
    const result = await assessPost(draft('instagram', [PORTRAIT]), { phase: 'draft', workspaceId: 'w1', lookups: lookups() })
    expect(result.publishBlocker).toBeUndefined()
    expect(result.blocked).toBe(false)
  })

  it('names the image that breaks it in a carousel', async () => {
    const result = await assessPost(draft('instagram', [PORTRAIT, TALL]), { phase: 'draft', workspaceId: 'w1', lookups: lookups() })
    expect(result.publishBlocker).toMatchObject({ error: 'image_aspect_ratio', mediaUrl: TALL })
  })

  it('a draft with no media reads no file', async () => {
    const l = lookups()
    const result = await assessPost(draft('linkedin', []), { phase: 'draft', workspaceId: 'w1', lookups: l })
    expect(result.publishBlocker).toBeUndefined()
    expect(l.factReads).toBe(0)
  })
})
