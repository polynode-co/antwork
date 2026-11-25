/**
 * An Instagram Story video over 60 seconds passed the draft, schedule and
 * publish checks, then failed in Instagram's processing as "couldn't process
 * this video" (#3341). Meta: "Story Video Specifications ... Duration: 60
 * seconds maximum". It is now refused like any over-length video, with the
 * trim advice, and the same file as a Reel still goes.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('lookups are injected');
  },
}))

import { assessPost, storyVideoProblem, type MediaLookups } from '@/lib/posts/post-readiness'
import { INSTAGRAM_STORY_MAX_VIDEO_SECONDS, storyMaxVideoSeconds } from '@/lib/platforms/common/story-rules'
import { publishVerdictView } from '@/components/workspace/compose/publish-verdict-view'

const CLIP = 'https://firebasestorage.googleapis.com/v0/b/x/o/clip.mp4'
const SHORT = 'https://firebasestorage.googleapis.com/v0/b/x/o/short.mp4'
const UNKNOWN = 'https://firebasestorage.googleapis.com/v0/b/x/o/unknown.mp4'

const LENGTHS: Record<string, number> = { [CLIP]: 63, [SHORT]: 45 }

function lookups(): MediaLookups {
  return {
    mediaTypes: async () => new Map<string, string>(),
    mediaDurations: async (_ws: string, urls: string[]) =>
      new Map(urls.filter((u) => u in LENGTHS).map((u) => [u, LENGTHS[u]] as [string, number])),
    mediaFacts: async () => new Map(),
  }
}

const STORY = { a1: { publishType: 'story' } }
const post = (platform: string, mediaUrls: string[], platformMetadata?: unknown) =>
  ({ id: 'p1', workspaceId: 'w1', platform, accountId: 'a1', text: '', mediaUrls, platformMetadata })

describe('story video length', () => {
  it('Meta caps an Instagram Story video at 60 seconds', () => {
    expect(INSTAGRAM_STORY_MAX_VIDEO_SECONDS).toBe(60)
    expect(storyMaxVideoSeconds('instagram')).toBe(60)
    expect(storyMaxVideoSeconds('facebook')).toBe(60)
    expect(storyMaxVideoSeconds('linkedin')).toBeNull()
  })

  it('a 63-second video on an Instagram Story is refused at draft time', async () => {
    const result = await assessPost(post('instagram', [CLIP], STORY), { phase: 'draft', workspaceId: 'w1', lookups: lookups() })
    expect(result.publishBlocker).toMatchObject({
      error: 'video_too_long',
      platform: 'instagram',
      mediaUrl: CLIP,
      durationSeconds: 63,
      maxDurationSeconds: 60,
    })
    expect(String(result.publishBlocker?.message)).toBe(
      'This video is 1:03 long and an Instagram Story accepts up to 1:00. Trim it before publishing.'
    )
    expect(result.blocked).toBe(true)
  })

  it('and at schedule time, by the dispatch guard', async () => {
    const { refusal } = await assessPost(post('instagram', [CLIP], STORY), { phase: 'dispatch', workspaceId: 'w1', lookups: lookups() })
    expect(refusal).toMatchObject({ error: 'video_too_long', maxDurationSeconds: 60, durationSeconds: 63 })
    expect(String(refusal?.howToFix)).toMatch(/Trim the video/)
  })

  it('the same video as a Reel (an Instagram feed video) is allowed', async () => {
    const draft = await assessPost(post('instagram', [CLIP]), { phase: 'draft', workspaceId: 'w1', lookups: lookups() })
    expect(draft.publishBlocker).toBeUndefined()
    const { refusal } = await assessPost(post('instagram', [CLIP]), { phase: 'dispatch', workspaceId: 'w1', lookups: lookups() })
    expect(refusal).toBeNull()
  })

  it('a Facebook Story is held to its 60 seconds before publish too', async () => {
    const { refusal } = await assessPost(post('facebook', [CLIP], STORY), { phase: 'dispatch', workspaceId: 'w1', lookups: lookups() })
    expect(refusal).toMatchObject({ error: 'video_too_long', maxDurationSeconds: 60, platform: 'facebook' })
    expect(String(refusal?.message)).toMatch(/a Facebook Story accepts up to 1:00/)
  })

  it('a story video within 60 seconds goes', async () => {
    const { refusal } = await assessPost(post('instagram', [SHORT], STORY), { phase: 'dispatch', workspaceId: 'w1', lookups: lookups() })
    expect(refusal).toBeNull()
  })

  it('an unknown length never blocks', async () => {
    const draft = await assessPost(post('instagram', [UNKNOWN], STORY), { phase: 'draft', workspaceId: 'w1', lookups: lookups() })
    expect(draft.publishBlocker).toBeUndefined()
    expect(storyVideoProblem(post('instagram', [UNKNOWN], STORY), [UNKNOWN], null, new Map())).toBeNull()
  })

  it('the composer reads the refusal as a too-long video, with its figures', () => {
    const view = publishVerdictView({
      blockers: [{ code: 'video_too_long', maxDurationSeconds: 60, durationSeconds: 63 }],
      dailyCap: null,
      tiktokVideoChecked: false,
    })
    expect(view.videoTooLong).toEqual({ maxSeconds: 60, actualSeconds: 63 })
    expect(publishVerdictView({ blockers: [], dailyCap: null, tiktokVideoChecked: false }).videoTooLong).toBeNull()
  })
})
