/**
 * Instagram Collab posts (#3632): up to 3 usernames invited as co-authors,
 * `platformMetadata[accountId].collaborators`, sent to Meta as the
 * container's `collaborators` on a feed image, a Reel or a carousel (on the
 * carousel container), never on a story.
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
import {
  collaboratorsFor,
  INSTAGRAM_MAX_COLLABORATORS,
  instagramCollaboratorsProblem,
  normalizeCollaborators,
} from '@/lib/platforms/instagram/collaborators'
import { isPreflightRejection } from '@/lib/platforms/common/error-parser'
import { normalizePlatformOptions, platformSettingFields } from '@/lib/posts/draft-input'
import { mapPlatformOptions } from '@/lib/api-v1/options'
import { carriedMetadata } from '@/lib/posts/editor-carried-metadata'
import { dispatchRefusal } from '@/lib/posts/dispatch-guards'
import { assessPost } from '@/lib/posts/post-readiness'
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
    content: { text: 'Made together', mediaUrls: media.map(storageUrl) },
    platformMetadata: { 'acc-ig': meta },
  }) as unknown as ScheduledPost

/** Every container Meta was asked to create, in order, and the host it went to. */
let containers: Array<{ url: string; body: Record<string, string> }>
let refuseCarousel: string | null

beforeEach(() => {
  containers = []
  refuseCarousel = null
  jest.spyOn(console, 'log').mockImplementation(() => {})
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'error').mockImplementation(() => {})
  // The publisher's waits (between items, container polls) pass at once.
  jest.spyOn(global, 'setTimeout').mockImplementation(((fn: () => void) => {
    fn()
    return 0
  }) as unknown as typeof setTimeout)
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith('/media') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      containers.push({ url, body })
      if (refuseCarousel && body.media_type === 'CAROUSEL') {
        return new Response(JSON.stringify({ error: { message: refuseCarousel, code: 100 } }), { status: 400 })
      }
      return Response.json({ id: `c${containers.length}` })
    }
    if (url.endsWith('/media_publish')) return Response.json({ id: 'ig-post-1' })
    if (url.includes('fields=status_code')) return Response.json({ status_code: 'FINISHED' })
    if (url.includes('fields=permalink')) return Response.json({ permalink: 'https://www.instagram.com/p/abc/' })
    throw new Error(`unexpected fetch ${url}`)
  }) as unknown as typeof fetch
})

afterEach(() => jest.restoreAllMocks())

describe('the container payload', () => {
  it('sends the collaborators on a feed image', async () => {
    await publishToInstagram(account(), post(['photo.jpg'], { collaborators: ['ana.makes', 'bo_studio'] }))
    expect(containers).toHaveLength(1)
    expect(containers[0].body.image_url).toBeDefined()
    expect(JSON.parse(containers[0].body.collaborators)).toEqual(['ana.makes', 'bo_studio'])
  })

  it('sends them on a Reel', async () => {
    await publishToInstagram(account(), post(['clip.mp4'], { collaborators: ['ana.makes'] }))
    expect(containers[0].body.media_type).toBe('REELS')
    expect(JSON.parse(containers[0].body.collaborators)).toEqual(['ana.makes'])
  })

  it('sends them on the carousel container, not on its items', async () => {
    await publishToInstagram(account(), post(['a.jpg', 'b.jpg'], { collaborators: ['ana.makes', 'bo_studio', 'cy'] }))
    const items = containers.filter((c) => c.body.is_carousel_item === 'true')
    const carousel = containers.find((c) => c.body.media_type === 'CAROUSEL')
    expect(items).toHaveLength(2)
    for (const item of items) expect(item.body.collaborators).toBeUndefined()
    expect(JSON.parse(carousel!.body.collaborators)).toEqual(['ana.makes', 'bo_studio', 'cy'])
  })

  it('sends them on both sign-ins: graph.instagram.com and graph.facebook.com', async () => {
    await publishToInstagram(account('instagram_business_login'), post(['photo.jpg'], { collaborators: ['ana.makes'] }))
    await publishToInstagram(account('facebook_login'), post(['photo.jpg'], { collaborators: ['ana.makes'] }))
    expect(containers.map((c) => new URL(c.url).host)).toEqual(['graph.instagram.com', 'graph.facebook.com'])
    for (const c of containers) expect(c.body.collaborators).toBe('["ana.makes"]')
  })

  it('sends nothing when the post has none', async () => {
    await publishToInstagram(account(), post(['photo.jpg'], {}))
    await publishToInstagram(account(), post(['a.jpg', 'b.jpg'], { collaborators: [] }))
    for (const c of containers) expect(c.body.collaborators).toBeUndefined()
  })
})

describe('refused before Meta is asked', () => {
  const refusal = async (p: ScheduledPost) => {
    const error = await publishToInstagram(account(), p).then(() => null, (e: unknown) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(containers).toHaveLength(0)
    return (error as Error).message
  }

  it('more than 3', async () => {
    expect(await refusal(post(['photo.jpg'], { collaborators: ['a', 'b', 'c', 'd'] }))).toMatch(/at most 3 collaborators/)
  })

  it('a name that is not an Instagram username', async () => {
    expect(await refusal(post(['photo.jpg'], { collaborators: ['ana makes!'] }))).toMatch(/is not an Instagram username/)
  })

  it('a story', async () => {
    expect(await refusal(post(['photo.jpg'], { publishType: 'story', collaborators: ['ana.makes'] }))).toMatch(
      /a story cannot have collaborators/
    )
  })
})

describe('when Meta refuses them', () => {
  it('says so and what to do, as a refusal that is not retried', async () => {
    refuseCarousel = 'Invalid collaborators: user not found'
    const error = await publishToInstagram(account(), post(['a.jpg', 'b.jpg'], { collaborators: ['nobody.here'] })).then(
      () => null,
      (e: unknown) => e
    )
    expect(isPreflightRejection(error)).toBe(true)
    expect((error as Error).message).toMatch(/^Instagram refused the collaborators on this post\./)
    expect((error as Error).message).toContain('Instagram said: Invalid collaborators: user not found')
  })
})

describe('the rules', () => {
  it('normalizes the way Instagram takes usernames', () => {
    expect(normalizeCollaborators(['@Ana.Makes', 'ana.makes', ' ', 'bo_studio'])).toEqual({ usernames: ['ana.makes', 'bo_studio'] })
    expect(normalizeCollaborators('@ana.makes, bo_studio')).toEqual({ usernames: ['ana.makes', 'bo_studio'] })
    expect(normalizeCollaborators(42)).toEqual({ problem: 'collaborators must be a list of Instagram usernames.' })
  })

  it('is the setting the composer, MCP and the API all read, capped at 3', () => {
    const field = platformSettingFields('instagram').find((f) => f.key === 'collaborators')
    expect(field).toMatchObject({ type: 'usernames', maxItems: INSTAGRAM_MAX_COLLABORATORS })
    expect(field?.placeholder).toMatch(/not a story/)
    expect(field?.placeholder).toMatch(/accept/)
    expect(platformSettingFields('facebook').some((f) => f.key === 'collaborators')).toBe(false)
  })

  it('reads only valid stored values for the send', () => {
    expect(collaboratorsFor({ 'acc-ig': { collaborators: ['Ana.Makes'] } }, 'acc-ig')).toEqual(['ana.makes'])
    expect(collaboratorsFor({ 'acc-ig': { collaborators: 'not a list!' } }, 'acc-ig')).toEqual([])
    expect(collaboratorsFor(undefined, 'acc-ig')).toEqual([])
  })

  it('the readiness refusal names the setting and the fix', () => {
    const story = { platform: 'instagram', accountId: 'a', id: 'p', platformMetadata: { a: { publishType: 'story', collaborators: ['x'] } } }
    expect(instagramCollaboratorsProblem(story)).toMatchObject({ error: 'invalid_option', setting: 'collaborators', postId: 'p' })
    expect(instagramCollaboratorsProblem({ ...story, platformMetadata: { a: { collaborators: ['x'] } } })).toBeNull()
    expect(instagramCollaboratorsProblem({ ...story, platform: 'facebook' })).toBeNull()
  })
})

describe('the dispatch guard and the draft', () => {
  const IMAGE = 'https://firebasestorage.googleapis.com/v0/b/bucket/o/workspaces%2Fws1%2Fmedia%2Fphoto.jpg?alt=media&token=t'
  const story = {
    platform: 'instagram',
    accountId: 'acc1',
    content: { text: '', mediaUrls: [IMAGE] },
    platformMetadata: { acc1: { publishType: 'story', collaborators: ['ana.makes'] } },
  }
  const lookups = () => ({
    mediaTypes: async () => new Map<string, string>(),
    mediaDurations: async () => new Map<string, number>(),
  })

  it('refuses the schedule or publish of a story with collaborators, with the settings link', async () => {
    const refusal = await dispatchRefusal('p1', story, 'ws1', lookups())
    expect(refusal).toMatchObject({ error: 'invalid_option', setting: 'collaborators', howToFix: expect.any(String) })
    expect(String(refusal?.settingsUrl)).toContain('/workspace/ws1/')
    const feed = { ...story, platformMetadata: { acc1: { publishType: 'timeline', collaborators: ['ana.makes'] } } }
    expect(await dispatchRefusal('p1', feed, 'ws1', lookups())).toBeNull()
  })

  it('is heard by the draft, as a blocker', async () => {
    const draft = await assessPost({ ...story, id: 'p1', workspaceId: 'ws1', mediaUrls: [IMAGE] }, { phase: 'draft', lookups: lookups() })
    expect(draft.publishBlocker).toMatchObject({ error: 'invalid_option', setting: 'collaborators' })
    expect(draft.blocked).toBe(true)
  })
})

describe('MCP and the API set it the same way', () => {
  it('stores the same normalized list from either', () => {
    const mcp = normalizePlatformOptions('instagram', { collaborators: ['@Ana.Makes', 'bo_studio'] }, { caller: 'mcp' })
    const api = mapPlatformOptions({ instagram: { collaborators: ['@Ana.Makes', 'bo_studio'] } }, [{ accountId: 'acc-ig', platform: 'instagram' }])
    expect(mcp).toEqual({ patch: { collaborators: ['ana.makes', 'bo_studio'] } })
    expect(api).toEqual({ platformMetadata: { 'acc-ig': { collaborators: ['ana.makes', 'bo_studio'] } }, errors: [] })
  })

  it('refuses the same things on both, with the reason', () => {
    const cases: Array<[unknown, RegExp]> = [
      [{ collaborators: ['a', 'b', 'c', 'd'] }, /at most 3 collaborators/],
      [{ collaborators: ['no spaces please'] }, /is not an Instagram username/],
      [{ publishType: 'story', collaborators: ['ana.makes'] }, /cannot be set on an Instagram story/],
    ]
    for (const [options, reason] of cases) {
      const mcp = normalizePlatformOptions('instagram', options, { caller: 'mcp' })
      expect('error' in mcp && mcp.error).toMatch(reason)
      const api = normalizePlatformOptions('instagram', options, { caller: 'api' })
      expect(api).toMatchObject({ error: 'invalid_option', message: expect.stringMatching(reason) })
    }
  })

  it('an empty list or null clears it', () => {
    expect(normalizePlatformOptions('instagram', { collaborators: [] }, { caller: 'mcp' })).toEqual({ patch: { collaborators: null } })
    expect(normalizePlatformOptions('instagram', { collaborators: null }, { caller: 'mcp', allowActions: true })).toEqual({
      patch: { collaborators: null },
    })
  })
})

describe('the web editor', () => {
  it('owns the setting, so clearing the field clears it', () => {
    expect(carriedMetadata({ 'acc-ig': { collaborators: ['ana.makes'], playlist: 'x' } })).toEqual({ 'acc-ig': { playlist: 'x' } })
  })
})
