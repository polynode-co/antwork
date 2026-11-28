/**
 * A Facebook Reel whose video had no recorded length in the library passed
 * schedule_post and was refused only at publish, by the publisher that reads
 * the file (#3545). The readiness checks now read the length from the stored
 * file when the library has none, so the send refuses it up front.
 */
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('lookups are injected');
  },
}))

import { assessPost, videoDurations, type MediaLookups } from '@/lib/posts/post-readiness'

const LONG = 'https://firebasestorage.googleapis.com/v0/b/x/o/long.mp4'
const RECORDED = 'https://firebasestorage.googleapis.com/v0/b/x/o/recorded.mp4'
const UNREADABLE = 'https://firebasestorage.googleapis.com/v0/b/x/o/unreadable.mp4'

function lookups(overrides: Partial<MediaLookups> = {}) {
  const mediaFacts = jest.fn(async (urls: string[]) => {
    const measured: Record<string, number> = { [LONG]: 121, [RECORDED]: 500 }
    return new Map(
      urls
        .filter((u) => u in measured)
        .map((u) => [u, { sizeBytes: 1000, width: 1080, height: 1920, fps: 30, durationSeconds: measured[u] }] as const)
    )
  })
  const l: MediaLookups = {
    mediaTypes: async () => new Map<string, string>(),
    // The library records only RECORDED's length.
    mediaDurations: async (_ws: string, urls: string[]) =>
      new Map(urls.filter((u) => u === RECORDED).map((u) => [u, 45] as [string, number])),
    mediaFacts,
    ...overrides,
  }
  return { lookups: l, mediaFacts }
}

const REEL = { a1: { publishType: 'reel' } }
const STORY = { a1: { publishType: 'story' } }
const post = (mediaUrls: string[], platformMetadata: unknown = REEL) =>
  ({ id: 'p1', workspaceId: 'w1', platform: 'facebook', accountId: 'a1', text: 'Hi', mediaUrls, platformMetadata })

describe('a video length the library does not hold', () => {
  it('a 121-second Facebook Reel with no recorded length is refused at schedule time', async () => {
    const { lookups: l } = lookups()
    const { refusal } = await assessPost(post([LONG]), { phase: 'dispatch', workspaceId: 'w1', lookups: l })
    expect(refusal).toMatchObject({
      error: 'video_too_long',
      platform: 'facebook',
      durationSeconds: 121,
      maxDurationSeconds: 90,
    })
  })

  it('a Facebook Story is measured from the file too, at draft time', async () => {
    const { lookups: l } = lookups()
    const draft = await assessPost(post([LONG], STORY), { phase: 'draft', workspaceId: 'w1', lookups: l })
    expect(draft.publishBlocker).toMatchObject({ error: 'video_too_long', maxDurationSeconds: 60, durationSeconds: 121 })
  })

  it('a recorded length wins, and the file is read only for videos without one', async () => {
    const { lookups: l, mediaFacts } = lookups()
    const durations = await videoDurations('w1', [RECORDED, LONG], l)
    expect(durations.get(RECORDED)).toBe(45)
    expect(durations.get(LONG)).toBe(121)
    expect(mediaFacts).toHaveBeenCalledWith([LONG])
  })

  it('a file that cannot be measured never blocks', async () => {
    const { lookups: l } = lookups()
    const { refusal } = await assessPost(post([UNREADABLE]), { phase: 'dispatch', workspaceId: 'w1', lookups: l })
    expect(refusal).toBeNull()
  })

  it('a failed file read never blocks', async () => {
    const { lookups: l } = lookups({
      mediaFacts: async () => {
        throw new Error('storage down')
      },
    })
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { refusal } = await assessPost(post([LONG]), { phase: 'dispatch', workspaceId: 'w1', lookups: l })
    expect(refusal).toBeNull()
    warn.mockRestore()
  })
})
