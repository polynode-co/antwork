/**
 * A public TikTok video TikTok took (`PUBLISH_COMPLETE`) but has not made
 * public yet has no video id, so no link, and List Videos does not return it.
 * It is published with `processing: true` on its `platformStatus.tiktok`
 * entry, every surface says "processing on TikTok" instead of a published
 * post with no link, and the metrics refresh clears the flag when it swaps in
 * the video id.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { isTikTokProcessing, TIKTOK_NON_PUBLIC_PRIVACY, TIKTOK_PROCESSING_NOTE } from '@/lib/platforms/tiktok/post-url'
import { agentPost } from '@/lib/posts/agent-post-reads'
import { serializePost } from '@/lib/api-v1/serialize'

const PUBLISH_ID = 'v_pub_file~v2-1.7644444444444444286'
const processing = { status: 'success', postId: PUBLISH_ID, publishId: PUBLISH_ID, processing: true }
const doc = (entry: Record<string, unknown>, status = 'published') => ({
  workspaceId: 'ws',
  status,
  platform: 'tiktok',
  accountId: 'acc',
  content: { text: 'Hi' },
  platformStatus: { tiktok: entry },
})

type Loose = Record<string, unknown>

describe('isTikTokProcessing', () => {
  it('is a success entry flagged processing that has no link', () => {
    expect(isTikTokProcessing(processing)).toBe(true)
  })

  it('is not once the link is there, or on a plain success, a failure or nothing', () => {
    expect(isTikTokProcessing({ ...processing, publishedUrl: 'https://www.tiktok.com/@/video/1' })).toBe(false)
    expect(isTikTokProcessing({ status: 'success', postId: PUBLISH_ID, publishId: PUBLISH_ID })).toBe(false)
    expect(isTikTokProcessing({ status: 'failed', processing: true })).toBe(false)
    expect(isTikTokProcessing(undefined)).toBe(false)
    expect(isTikTokProcessing('success')).toBe(false)
  })

  it('never applies to an audience TikTok gives no video id for', () => {
    expect([...TIKTOK_NON_PUBLIC_PRIVACY].sort()).toEqual(['FOLLOWER_OF_CREATOR', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'])
  })
})

describe('MCP post reads', () => {
  it('say a processing TikTok post is processing, not broken, and not to send it again', () => {
    const read = agentPost('p1', doc(processing)) as Loose
    expect(read.status).toBe('published')
    expect(read.processingOnTikTok).toBe(true)
    expect(read.nextStep).toBe(TIKTOK_PROCESSING_NOTE)
    expect(String(read.nextStep)).toMatch(/do not publish it again/)
  })

  it('say nothing once TikTok gave the video id', () => {
    const read = agentPost('p1', doc({ status: 'success', postId: '7644444444444444286', publishId: PUBLISH_ID })) as Loose
    expect(read).not.toHaveProperty('processingOnTikTok')
    expect(read).not.toHaveProperty('nextStep')
  })
})

describe('REST API', () => {
  it('marks a processing TikTok post `processing`, and only that one', () => {
    expect(serializePost('p1', doc(processing)).processing).toBe(true)
    expect(serializePost('p1', doc({ status: 'success', postId: '7644444444444444286' })).processing).toBe(false)
    expect(serializePost('p1', { ...doc({}), status: 'draft', platformStatus: {} }).processing).toBe(false)
  })
})

describe('the write and the clear', () => {
  const root = join(__dirname, '..', '..')
  const read = (p: string) => readFileSync(join(root, p), 'utf8')

  it('the publish writes the flag the TikTok publisher returns', () => {
    expect(read('src/app/api/posts/publish/[platform]/route.ts')).toMatch(/result\?\.processing === true && \{ processing: true \}/)
    expect(read('src/lib/platforms/tiktok/publisher.ts')).toMatch(/tiktokTookIt && TIKTOK_NON_PUBLIC_PRIVACY\.has\(privacyLevel\) \? \{\} : \{ processing: true/)
  })

  it('resolving the video id clears it', () => {
    expect(read('src/lib/services/metrics-refresh-service.ts')).toMatch(/'platformStatus\.tiktok\.processing': FieldValue\.delete\(\)/)
  })
})
