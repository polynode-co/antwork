/**
 * Changing a video already on the channel (#2766): `youtube/manage.ts`, the
 * caption checks in `youtube/captions.ts`, and the gate and refusals of
 * `edit-published-youtube.ts`. No real YouTube is called.
 */

import {
  addYouTubeVideoToPlaylist,
  updateYouTubeChannelProfile,
  updateYouTubeVideoSnippet,
  uploadYouTubeCaption,
  YouTubeScopeMissingError,
} from '@/lib/platforms/youtube/manage'
import { normalizeCaptions } from '@/lib/platforms/youtube/captions'
import { editPublishedYouTube, youtubeLiveChangeFrom } from '@/lib/posts/edit-published-youtube'
import { liveEditRefusalAnswer } from '@/lib/posts/live-edit-refusals'
import { normalizePlatformOptions } from '@/lib/posts/draft-input'
import type { SocialAccount } from '@/types/database'

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn(), set: jest.fn() }) }) }),
  getAdminAuth: () => ({}),
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/youtube/token', () => ({
  isYouTubeTokenExpired: () => false,
  refreshYouTubeToken: jest.fn(async () => 'fresh'),
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { now: () => ({ toDate: () => new Date('2026-11-11T10:00:00Z') }) },
  FieldPath: class {
    segments: string[]
    constructor(...segments: string[]) {
      this.segments = segments
    }
  },
}))
let inReview = true
jest.mock('@/lib/socials/youtube-scopes', () => ({
  YOUTUBE_SCOPES: ['https://www.googleapis.com/auth/youtube.upload'],
  YOUTUBE_REPLY_SCOPES: ['https://www.googleapis.com/auth/youtube.force-ssl'],
  youtubeForceSslRequestedFor: () => inReview,
}))
// The thumbnail image a test hands the editor: a JPEG unless a test says otherwise.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
let thumbnailImage: { status: number; contentType: string; body: Buffer } = { status: 200, contentType: 'image/jpeg', body: JPEG }
jest.mock('@/lib/ssrf-safe-fetch', () => ({
  ssrfSafeFetch: jest.fn(async () => ({
    ok: thumbnailImage.status < 400,
    status: thumbnailImage.status,
    headers: new Headers({ 'content-type': thumbnailImage.contentType }),
    body: thumbnailImage.body,
    finalUrl: 'x',
  })),
}))

const account = { id: 'acc1', accessToken: 'tok', refreshToken: 'r', ownerId: 'owner1' } as unknown as SocialAccount
const SRT = '1\n00:00:01,000 --> 00:00:04,000\nHello\n'

const json = (body: unknown, status = 200) =>
  ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body }) as unknown as Response

const scopeError = () =>
  json({ error: { code: 403, message: 'Request had insufficient authentication scopes.', errors: [{ reason: 'insufficientPermissions' }] } }, 403)

describe('updateYouTubeVideoSnippet', () => {
  it('reads the snippet and sends it back whole with the new title', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (!init?.method) return json({ items: [{ id: 'v1', snippet: { title: 'Old', description: 'd', categoryId: '27', tags: ['a'], defaultLanguage: 'ar' } }] })
      return json({ id: 'v1' })
    }) as unknown as typeof fetch

    const done = await updateYouTubeVideoSnippet(account, 'v1', { title: 'New title' }, fetchImpl)

    expect(done).toEqual({ title: 'New title', description: 'd', tags: ['a'] })
    expect(calls[1].url).toContain('/videos?part=snippet')
    expect(calls[1].init?.method).toBe('PUT')
    expect(JSON.parse(String(calls[1].init?.body))).toEqual({
      id: 'v1',
      snippet: { title: 'New title', description: 'd', categoryId: '27', tags: ['a'], defaultLanguage: 'ar' },
    })
  })

  it('replaces the tags and sets the spoken language, keeping the rest of the snippet (#2947)', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (!init?.method) return json({ items: [{ id: 'v1', snippet: { title: 'Old', description: 'd', categoryId: '27', tags: ['a'] } }] })
      return json({ id: 'v1' })
    }) as unknown as typeof fetch

    const done = await updateYouTubeVideoSnippet(account, 'v1', { tags: ['solar', 'home battery'], defaultAudioLanguage: 'ar' }, fetchImpl)

    expect(done).toEqual({ title: 'Old', description: 'd', tags: ['solar', 'home battery'], defaultAudioLanguage: 'ar' })
    expect(JSON.parse(String(calls[1].init?.body)).snippet).toEqual({
      title: 'Old',
      description: 'd',
      categoryId: '27',
      tags: ['solar', 'home battery'],
      defaultAudioLanguage: 'ar',
    })
  })

  it('throws YouTubeScopeMissingError on a token without youtube.force-ssl', async () => {
    const fetchImpl = jest.fn(async () => scopeError()) as unknown as typeof fetch
    await expect(updateYouTubeVideoSnippet(account, 'v1', { title: 'x' }, fetchImpl)).rejects.toBeInstanceOf(YouTubeScopeMissingError)
  })
})

describe('uploadYouTubeCaption', () => {
  it('sends a multipart body with the snippet and the file text', async () => {
    let sent: RequestInit | undefined
    let target = ''
    const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
      sent = init
      target = url
      return json({ id: 'cap1' })
    }) as unknown as typeof fetch

    const out = await uploadYouTubeCaption(account, 'v1', { language: 'ar', name: 'Arabic', srt: SRT }, fetchImpl)

    expect(out.id).toBe('cap1')
    expect(target).toContain('/upload/youtube/v3/captions?part=snippet&uploadType=multipart')
    expect(String((sent?.headers as Record<string, string>)['Content-Type'])).toMatch(/^multipart\/related; boundary=/)
    expect(String(sent?.body)).toContain('"language":"ar"')
    expect(String(sent?.body)).toContain('00:00:01,000 --> 00:00:04,000')
  })
})

describe('addYouTubeVideoToPlaylist', () => {
  it('finds a playlist by name across pages, case-insensitively', async () => {
    const urls: string[] = []
    const fetchImpl = jest.fn(async (url: string) => {
      urls.push(url)
      if (url.includes('mine=true') && !url.includes('pageToken')) return json({ items: [{ id: 'PLa', snippet: { title: 'Other' } }], nextPageToken: 'n2' })
      if (url.includes('pageToken=n2')) return json({ items: [{ id: 'PLb', snippet: { title: 'Example Lessons' } }] })
      return json({ id: 'item1' })
    }) as unknown as typeof fetch

    const out = await addYouTubeVideoToPlaylist(account, 'v1', 'example lessons', { fetchImpl })

    expect(out).toEqual({ playlistId: 'PLb', title: 'Example Lessons', created: false })
    expect(urls.some((u) => u.includes('playlists?part=snippet,status'))).toBe(false)
    expect(urls[urls.length - 1]).toContain('/playlistItems?part=snippet')
  })

  it('creates a missing playlist with the video privacy', async () => {
    const bodies: unknown[] = []
    const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
      if (init?.body) bodies.push(JSON.parse(String(init.body)))
      if (url.includes('mine=true')) return json({ items: [] })
      if (url.includes('playlists?part=snippet,status')) return json({ id: 'PLnew' })
      return json({ id: 'item1' })
    }) as unknown as typeof fetch

    const out = await addYouTubeVideoToPlaylist(account, 'v1', 'Shorts 2026', { privacyStatus: 'unlisted', fetchImpl })

    expect(out).toEqual({ playlistId: 'PLnew', title: 'Shorts 2026', created: true })
    expect(bodies[0]).toEqual({ snippet: { title: 'Shorts 2026' }, status: { privacyStatus: 'unlisted' } })
    expect(bodies[1]).toEqual({ snippet: { playlistId: 'PLnew', resourceId: { kind: 'youtube#video', videoId: 'v1' } } })
  })
})

describe('caption checks', () => {
  it('takes valid tracks and refuses a bad language, a non-caption file or too many', () => {
    expect(normalizeCaptions([{ language: 'en', srt: SRT }])).toEqual({ captions: [{ language: 'en', srt: SRT }] })
    expect('problem' in normalizeCaptions([{ language: 'english!', srt: SRT }])).toBe(true)
    expect('problem' in normalizeCaptions([{ language: 'en', srt: 'just text' }])).toBe(true)
    expect('problem' in normalizeCaptions(Array.from({ length: 6 }, () => ({ language: 'en', srt: SRT })))).toBe(true)
  })

  it('accepts captions and a playlist as YouTube draft settings', () => {
    const out = normalizePlatformOptions('youtube', { playlist: 'Lessons', captions: [{ language: 'ar', srt: SRT }] }, { caller: 'mcp' })
    expect(out).toEqual({ patch: { playlist: 'Lessons', captions: [{ language: 'ar', srt: SRT }] } })
    const bad = normalizePlatformOptions('youtube', { captions: [{ language: 'ar' }] }, { caller: 'mcp' })
    expect(bad).toEqual({
      error: "captions: each caption needs `srt`, the SRT or WebVTT file's text.",
      code: 'invalid_arguments',
    })
  })

  it.each([
    ['not a list', 'text'],
    ['no language', [{ srt: SRT }]],
    ['text without timings', [{ language: 'en', srt: 'just text' }]],
    ['too many tracks', Array.from({ length: 6 }, () => ({ language: 'en', srt: SRT }))],
  ])('refuses captions with a code for the agent, and invalid_option for the API: %s', (_name, captions) => {
    expect(normalizePlatformOptions('youtube', { captions }, { caller: 'mcp' })).toEqual({
      error: expect.stringMatching(/^captions/),
      code: 'invalid_arguments',
    })
    expect(normalizePlatformOptions('youtube', { captions }, { caller: 'api' })).toMatchObject({ error: 'invalid_option' })
  })

  it('takes the spoken language as an upload setting, and refuses what is not a language code (#2947)', () => {
    expect(normalizePlatformOptions('youtube', { defaultAudioLanguage: ' pt-BR ' }, { caller: 'mcp' })).toEqual({
      patch: { defaultAudioLanguage: 'pt-BR' },
    })
    const bad = normalizePlatformOptions('youtube', { defaultAudioLanguage: 'Portuguese' }, { caller: 'mcp' })
    expect('error' in bad && bad.error).toMatch(/language code/)
  })
})

describe('youtubeLiveChangeFrom', () => {
  it('takes only the live keys on a YouTube post', () => {
    expect(youtubeLiveChangeFrom({ platform: 'youtube' }, { title: 'T', playlist: 'P' })).toEqual({ title: 'T', playlist: 'P' })
    expect(youtubeLiveChangeFrom({ platform: 'youtube' }, { tags: ['a'], defaultAudioLanguage: 'en' })).toEqual({ tags: ['a'], defaultAudioLanguage: 'en' })
    expect(youtubeLiveChangeFrom({ platform: 'youtube' }, { thumbnailUrl: 'https://x/t.jpg' })).toEqual({ thumbnailUrl: 'https://x/t.jpg' })
    expect(youtubeLiveChangeFrom({ platform: 'youtube' }, { privacyStatus: 'public' })).toBeNull()
    expect(youtubeLiveChangeFrom({ platform: 'linkedin' }, { title: 'T' })).toBeNull()
  })
})

describe('editPublishedYouTube', () => {
  const postUpdate = jest.fn(async () => undefined)
  const base = {
    post: { accountId: 'acc1', platform: 'youtube', platformMetadata: { acc1: { privacyStatus: 'public' } } },
    postRef: { update: postUpdate } as never,
    account,
    ownerId: 'owner1',
    videoId: 'v1',
    text: undefined,
    actorId: 'owner1',
  }
  const realFetch = global.fetch

  beforeEach(() => {
    inReview = true
    thumbnailImage = { status: 200, contentType: 'image/jpeg', body: JPEG }
    postUpdate.mockClear()
  })
  afterEach(() => {
    global.fetch = realFetch
  })

  it('answers youtube_manage_unavailable, with the Studio link, before calling YouTube outside the gate', async () => {
    inReview = false
    global.fetch = jest.fn() as unknown as typeof fetch

    const out = await editPublishedYouTube({ ...base, change: { title: 'New' } })

    expect(out).toEqual({ ok: false, refusal: { kind: 'youtube_manage_unavailable', studioUrl: 'https://studio.youtube.com/video/v1/edit' } })
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('answers reconnect_required when the token lacks the scope', async () => {
    global.fetch = jest.fn(async () => scopeError()) as unknown as typeof fetch

    const out = await editPublishedYouTube({ ...base, change: { title: 'New' } })

    expect(out).toEqual({ ok: false, refusal: expect.objectContaining({ kind: 'reconnect_required', platform: 'youtube' }) })
    expect(postUpdate).not.toHaveBeenCalled()
  })

  it('refuses a bad change before YouTube is called', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch
    expect((await editPublishedYouTube({ ...base, change: { title: 'x'.repeat(101) } })).ok).toBe(false)
    expect((await editPublishedYouTube({ ...base, change: {} })).ok).toBe(false)
    expect((await editPublishedYouTube({ ...base, change: { defaultAudioLanguage: 'Arabic language' } })).ok).toBe(false)
    expect((await editPublishedYouTube({ ...base, change: { tags: ['<b>'] } })).ok).toBe(false)
    expect(global.fetch).not.toHaveBeenCalled()
  })

  it('changes the title, adds the playlist, and reports a caption YouTube refused', async () => {
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/videos?part=snippet&id=')) return json({ items: [{ id: 'v1', snippet: { title: 'Old', description: 'd', categoryId: '22' } }] })
      if (url.includes('/captions')) return json({ error: { message: 'Caption track already exists.' } }, 409)
      if (url.includes('mine=true')) return json({ items: [{ id: 'PLx', snippet: { title: 'Lessons' } }] })
      return json({ id: init?.method ? 'ok' : 'x' })
    }) as unknown as typeof fetch

    const out = await editPublishedYouTube({ ...base, change: { title: 'New', playlist: 'Lessons', captions: [{ language: 'en', srt: SRT }] } })

    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.changed).toEqual(['title', 'playlist'])
    expect(out.result.notApplied).toEqual([{ change: 'captions:en', message: expect.stringContaining('Caption track already exists.') }])
    expect(postUpdate).toHaveBeenCalledTimes(1)
  })

  it('changes the tags and the spoken language on YouTube and on the post (#2947)', async () => {
    const sent: unknown[] = []
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method) return json({ items: [{ id: 'v1', snippet: { title: 'Old', description: 'd', categoryId: '22' } }] })
      sent.push(JSON.parse(String(init.body)))
      return json({ id: 'v1' })
    }) as unknown as typeof fetch

    const out = await editPublishedYouTube({ ...base, change: { tags: 'solar, home battery', defaultAudioLanguage: 'es' } })

    expect(out.ok).toBe(true)
    if (!out.ok) return
    expect(out.result.changed).toEqual(['tags', 'defaultAudioLanguage'])
    expect(out.result.tags).toEqual(['solar', 'home battery'])
    expect(sent).toEqual([{ id: 'v1', snippet: expect.objectContaining({ tags: ['solar', 'home battery'], defaultAudioLanguage: 'es', title: 'Old' }) }])
    const fields = (postUpdate.mock.calls[0] as unknown[]).filter((_, i) => i % 2 === 0) as Array<{ segments?: string[] }>
    expect(fields.map((f) => f.segments?.join('.'))).toEqual(
      expect.arrayContaining(['platformMetadata.acc1.tags', 'platformMetadata.acc1.defaultAudioLanguage']),
    )
  })

  describe('a new thumbnail (#3568)', () => {
    const THUMB = 'https://cdn.example.com/thumb.jpg'

    it('calls thumbnails.set for a channel without youtube.force-ssl, and records the new image', async () => {
      inReview = false
      const calls: Array<{ url: string; init?: RequestInit }> = []
      global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return json({ kind: 'youtube#thumbnailSetResponse' })
      }) as unknown as typeof fetch

      const out = await editPublishedYouTube({ ...base, change: { thumbnailUrl: THUMB } })

      expect(out.ok).toBe(true)
      if (!out.ok) return
      expect(out.result.changed).toEqual(['thumbnail'])
      expect(calls).toHaveLength(1)
      expect(calls[0].url).toBe('https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=v1&uploadType=media')
      expect(calls[0].init).toEqual(expect.objectContaining({ method: 'POST' }))
      expect((calls[0].init?.headers as Record<string, string>)['Content-Type']).toBe('image/jpeg')
      expect((calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer tok')
      const pairs = postUpdate.mock.calls[0] as unknown[]
      const at = pairs.findIndex((p) => (p as { segments?: string[] })?.segments?.join('.') === 'platformMetadata.acc1.thumbnailUrl')
      expect(at).toBeGreaterThanOrEqual(0)
      expect(pairs[at + 1]).toBe(THUMB)
    })

    it('refuses an oversized or non-image file, or a link that is not one, before YouTube is called', async () => {
      inReview = false
      global.fetch = jest.fn() as unknown as typeof fetch

      thumbnailImage = { status: 200, contentType: 'image/jpeg', body: Buffer.concat([JPEG, Buffer.alloc(2 * 1024 * 1024)]) }
      const big = await editPublishedYouTube({ ...base, change: { thumbnailUrl: THUMB } })
      expect(big).toEqual({ ok: false, refusal: { kind: 'invalid_change', message: expect.stringContaining('2 MB') } })

      thumbnailImage = { status: 200, contentType: 'image/gif', body: Buffer.from('GIF89a') }
      const gif = await editPublishedYouTube({ ...base, change: { thumbnailUrl: THUMB } })
      expect(gif).toEqual({ ok: false, refusal: { kind: 'invalid_change', message: expect.stringContaining('JPEG or PNG') } })

      const notALink = await editPublishedYouTube({ ...base, change: { thumbnailUrl: 'thumb.jpg' } })
      expect(notALink).toEqual({ ok: false, refusal: { kind: 'invalid_change', message: expect.stringContaining('https link') } })

      expect(global.fetch).not.toHaveBeenCalled()
      expect(postUpdate).not.toHaveBeenCalled()
    })

    it('answers a 403 with the phone verification advice, and changes nothing', async () => {
      inReview = false
      global.fetch = jest.fn(async () =>
        json({ error: { code: 403, message: 'The authenticated user doesn’t have permissions to upload and set custom video thumbnails.', errors: [{ reason: 'forbidden' }] } }, 403),
      ) as unknown as typeof fetch

      const out = await editPublishedYouTube({ ...base, change: { thumbnailUrl: THUMB } })

      expect(out).toEqual({ ok: false, refusal: { kind: 'youtube_thumbnail_refused', reason: 'unverified_channel' } })
      expect(postUpdate).not.toHaveBeenCalled()
      if (out.ok) return
      const answer = liveEditRefusalAnswer(out.refusal)
      expect(answer).toEqual(expect.objectContaining({ status: 409, code: 'youtube_thumbnail_unverified_channel' }))
      expect(answer.message).toContain('verified phone number')
      expect(answer.message).toContain('https://www.youtube.com/verify')
    })

    it('answers a 429 as too many recent thumbnails', async () => {
      inReview = false
      global.fetch = jest.fn(async () => json({ error: { code: 429, errors: [{ reason: 'uploadRateLimitExceeded' }] } }, 429)) as unknown as typeof fetch

      const out = await editPublishedYouTube({ ...base, change: { thumbnailUrl: THUMB } })

      expect(out).toEqual({ ok: false, refusal: { kind: 'youtube_thumbnail_refused', reason: 'rate_limited' } })
      if (!out.ok) expect(liveEditRefusalAnswer(out.refusal)).toEqual(expect.objectContaining({ status: 429, code: 'youtube_thumbnail_rate_limited' }))
    })

    it('keeps the youtube.force-ssl gate for the rest, also sent with a thumbnail, and says the thumbnail can go alone', async () => {
      inReview = false
      global.fetch = jest.fn() as unknown as typeof fetch

      const out = await editPublishedYouTube({ ...base, change: { title: 'New', thumbnailUrl: THUMB } })

      expect(out).toEqual({
        ok: false,
        refusal: { kind: 'youtube_manage_unavailable', studioUrl: 'https://studio.youtube.com/video/v1/edit', thumbnailAlone: true },
      })
      expect(global.fetch).not.toHaveBeenCalled()
      if (!out.ok) expect(liveEditRefusalAnswer(out.refusal).message).toContain('send thumbnailUrl by itself')
    })

    it('sets the thumbnail after the title where the channel has the gate, and reports it when YouTube refuses it', async () => {
      global.fetch = jest.fn(async (url: string) => {
        if (url.includes('/videos?part=snippet&id=')) return json({ items: [{ id: 'v1', snippet: { title: 'Old', description: 'd', categoryId: '22' } }] })
        if (url.includes('/thumbnails/set')) return json({ error: { code: 403, message: 'forbidden' } }, 403)
        return json({ id: 'v1' })
      }) as unknown as typeof fetch

      const out = await editPublishedYouTube({ ...base, change: { title: 'New', thumbnailUrl: THUMB } })

      expect(out.ok).toBe(true)
      if (!out.ok) return
      expect(out.result.changed).toEqual(['title'])
      expect(out.result.notApplied).toEqual([{ change: 'thumbnail', message: expect.stringContaining('403') }])
    })
  })
})

describe('updateYouTubeChannelProfile (update_profile, #261)', () => {
  const channelAccount = { ...account, accountId: 'UCchan' } as unknown as SocialAccount
  const listed = {
    items: [
      {
        id: 'UCchan',
        snippet: { title: 'Chan', customUrl: '@chan' },
        brandingSettings: { channel: { title: 'Chan', description: 'Old', keywords: 'a b' }, image: { bannerExternalUrl: 'https://old' } },
      },
    ],
  }

  it('sends the whole branding part back with the new description and banner', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(json(listed))
      .mockResolvedValueOnce(json({ url: 'https://new-banner' }))
      .mockImplementationOnce(async (_url: string, init: RequestInit) => json(JSON.parse(String(init.body))))
    const out = await updateYouTubeChannelProfile(
      channelAccount,
      { description: 'New', banner: { body: JPEG, contentType: 'image/jpeg' } },
      fetchImpl as unknown as typeof fetch,
    )
    expect(fetchImpl.mock.calls[0][0]).toContain('channels?part=snippet,brandingSettings&id=UCchan')
    expect(fetchImpl.mock.calls[1][0]).toContain('/upload/youtube/v3/channelBanners/insert')
    const [url, init] = fetchImpl.mock.calls[2]
    expect(url).toContain('channels?part=brandingSettings')
    expect(JSON.parse(String(init.body))).toEqual({
      id: 'UCchan',
      brandingSettings: { channel: { title: 'Chan', description: 'New', keywords: 'a b' }, image: { bannerExternalUrl: 'https://new-banner' } },
    })
    expect(out).toMatchObject({ title: 'Chan', handle: '@chan', description: 'New', bannerUrl: 'https://new-banner' })
  })

  it('a token without youtube.force-ssl throws YouTubeScopeMissingError', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(json(listed))
      .mockResolvedValueOnce(json({ error: { errors: [{ reason: 'insufficientPermissions' }] } }, 403))
    await expect(updateYouTubeChannelProfile(channelAccount, { description: 'New' }, fetchImpl as unknown as typeof fetch)).rejects.toBeInstanceOf(
      YouTubeScopeMissingError,
    )
  })
})
