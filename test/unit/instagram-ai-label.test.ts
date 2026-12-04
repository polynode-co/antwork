/**
 * Instagram's AI info label: `platformMetadata[accountId].aiGenerated`, sent to
 * Meta as `is_ai_generated=true` on the media container (a feed image, a Reel,
 * a story) or on a carousel's container only, never its children. Off, the
 * request carries no such parameter.
 */

const file = {
  exists: jest.fn(async () => [true]),
  getMetadata: jest.fn(async () => [{ contentType: 'image/jpeg', size: '100' }]),
  download: jest.fn(async () => [Buffer.from('img')]),
  getSignedUrl: jest.fn(async () => ['https://signed.example.com/file']),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({ collection: jest.fn(() => ({ doc: jest.fn(() => ({ update: jest.fn() })) })) })),
  getAdminStorage: jest.fn(() => ({ bucket: () => ({ name: 'bucket', file: () => file }) })),
}))
jest.mock('@/lib/platforms/common/image-processor', () => ({
  adaptAndUploadForPlatform: jest.fn(async () => ({ wasProcessed: false })),
}))
jest.mock('@/lib/platforms/instagram/token', () => ({
  isInstagramTokenExpired: jest.fn(() => false),
  refreshInstagramToken: jest.fn(),
}))

import { publishToInstagram } from '@/lib/platforms/instagram/publisher'
import { aiGeneratedFor } from '@/lib/platforms/instagram/ai-label'
import { normalizePlatformOptions, platformSettingFields } from '@/lib/posts/draft-input'
import { mapPlatformOptions } from '@/lib/api-v1/options'
import { carriedMetadata } from '@/lib/posts/editor-carried-metadata'
import type { ScheduledPost, SocialAccount } from '@/types/database'

const storageUrl = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`media/ws/${name}`)}?alt=media&token=t`

const account = (loginType?: SocialAccount['loginType']) =>
  ({ id: 'acc-ig', accountId: '1789', accountName: 'shop', platform: 'instagram', accessToken: 'tok', loginType }) as unknown as SocialAccount

const post = (media: string[], meta: Record<string, unknown>): ScheduledPost =>
  ({
    id: 'p1',
    accountId: 'acc-ig',
    platform: 'instagram',
    content: { text: 'Made with a model', mediaUrls: media.map(storageUrl) },
    platformMetadata: { 'acc-ig': meta },
  }) as unknown as ScheduledPost

/** Every container Meta was asked to create, in order, and the host it went to. */
let containers: Array<{ url: string; body: Record<string, string> }>

beforeEach(() => {
  containers = []
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn()
    return 0
  }) as unknown as typeof setTimeout)
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/media') && init?.method === 'POST') {
      containers.push({ url, body: JSON.parse(String(init.body)) })
      return Response.json({ id: `c${containers.length}` })
    }
    if (url.endsWith('/media_publish')) return Response.json({ id: 'ig-post-1' })
    if (url.includes('fields=status_code')) return Response.json({ status_code: 'FINISHED' })
    if (url.includes('fields=permalink')) return Response.json({ permalink: 'https://www.instagram.com/p/abc/' })
    throw new Error(`unexpected fetch ${url}`)
  }) as unknown as typeof fetch
})

afterEach(() => jest.restoreAllMocks())

describe('the container payload, with the label on', () => {
  it('carries is_ai_generated on a feed image', async () => {
    await publishToInstagram(account(), post(['photo.jpg'], { aiGenerated: true }))
    expect(containers).toHaveLength(1)
    expect(containers[0].body.image_url).toBeDefined()
    expect(containers[0].body.is_ai_generated).toBe('true')
  })

  it('on a Reel', async () => {
    await publishToInstagram(account(), post(['clip.mp4'], { aiGenerated: true }))
    expect(containers[0].body.media_type).toBe('REELS')
    expect(containers[0].body.is_ai_generated).toBe('true')
  })

  it('on a story', async () => {
    await publishToInstagram(account(), post(['photo.jpg'], { publishType: 'story', aiGenerated: true }))
    expect(containers[0].body.media_type).toBe('STORIES')
    expect(containers[0].body.is_ai_generated).toBe('true')
  })

  it('on the carousel container only, never its children', async () => {
    await publishToInstagram(account(), post(['a.jpg', 'b.jpg'], { aiGenerated: true }))
    const items = containers.filter((c) => c.body.is_carousel_item === 'true')
    const carousel = containers.find((c) => c.body.media_type === 'CAROUSEL')
    expect(items).toHaveLength(2)
    for (const item of items) expect(item.body.is_ai_generated).toBeUndefined()
    expect(carousel!.body.is_ai_generated).toBe('true')
  })

  it('on both sign-ins: graph.instagram.com and graph.facebook.com', async () => {
    await publishToInstagram(account('instagram_business_login'), post(['photo.jpg'], { aiGenerated: true }))
    await publishToInstagram(account('facebook_login'), post(['photo.jpg'], { aiGenerated: true }))
    expect(containers.map((c) => new URL(c.url).host)).toEqual(['graph.instagram.com', 'graph.facebook.com'])
    for (const c of containers) expect(c.body.is_ai_generated).toBe('true')
  })
})

describe('the container payload, with the label off', () => {
  it('leaves the request as it was: no is_ai_generated at all', async () => {
    await publishToInstagram(account(), post(['photo.jpg'], {}))
    await publishToInstagram(account(), post(['clip.mp4'], { aiGenerated: false }))
    await publishToInstagram(account(), post(['photo.jpg'], { publishType: 'story' }))
    await publishToInstagram(account(), post(['a.jpg', 'b.jpg'], { aiGenerated: false }))
    expect(containers.length).toBeGreaterThan(4)
    for (const c of containers) expect('is_ai_generated' in c.body).toBe(false)
  })
})

describe('the setting', () => {
  it('is a bool the composer, MCP and the API all read, off by default', () => {
    const field = platformSettingFields('instagram').find((f) => f.key === 'aiGenerated')
    expect(field).toMatchObject({ type: 'bool', default: false })
    expect(platformSettingFields('facebook').some((f) => f.key === 'aiGenerated')).toBe(false)
  })

  it('reads only a stored true as on', () => {
    expect(aiGeneratedFor({ 'acc-ig': { aiGenerated: true } }, 'acc-ig')).toBe(true)
    expect(aiGeneratedFor({ 'acc-ig': { aiGenerated: 'true' } }, 'acc-ig')).toBe(false)
    expect(aiGeneratedFor({ 'acc-ig': {} }, 'acc-ig')).toBe(false)
    expect(aiGeneratedFor({ other: { aiGenerated: true } }, 'acc-ig')).toBe(false)
    expect(aiGeneratedFor(undefined, 'acc-ig')).toBe(false)
  })

  it('MCP and the API store it the same way, where they used to refuse it', () => {
    const mcp = normalizePlatformOptions('instagram', { aiGenerated: true }, { caller: 'mcp' })
    const api = mapPlatformOptions({ instagram: { aiGenerated: true } }, [{ accountId: 'acc-ig', platform: 'instagram' }])
    expect(mcp).toEqual({ patch: { aiGenerated: true } })
    expect(api).toEqual({ platformMetadata: { 'acc-ig': { aiGenerated: true } }, errors: [] })
  })

  it('refuses a value that is not true or false', () => {
    const mcp = normalizePlatformOptions('instagram', { aiGenerated: 'yes please' }, { caller: 'mcp' })
    expect('error' in mcp).toBe(true)
  })

  it('the web editor owns it, so turning the toggle off clears it', () => {
    expect(carriedMetadata({ 'acc-ig': { aiGenerated: true, playlist: 'x' } })).toEqual({ 'acc-ig': { playlist: 'x' } })
  })
})
