/**
 * The record `publishToBluesky` sends to `com.atproto.repo.createRecord`, for
 * each kind of post: text only, a link card, images, a video.
 */
const files: Record<string, { buffer: Buffer; contentType: string }> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn() }) }) }),
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        exists: async () => [path in files],
        // Ranged like Firebase Storage (inclusive end): videos are streamed, not downloaded (#2929).
        download: async (o?: { start?: number; end?: number }) => [
          files[path].buffer.subarray(o?.start ?? 0, (o?.end ?? files[path].buffer.length - 1) + 1),
        ],
        createReadStream: (o?: { start?: number; end?: number }) =>
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          require('node:stream').Readable.from([
            files[path].buffer.subarray(o?.start ?? 0, (o?.end ?? files[path].buffer.length - 1) + 1),
          ]),
        getMetadata: async () => [{ contentType: files[path].contentType, size: String(files[path].buffer.length) }],
      }),
    }),
  }),
}))
const fetchLinkCard = jest.fn()
jest.mock('@/lib/platforms/bluesky/link-card', () => ({ fetchLinkCard: (...args: unknown[]) => fetchLinkCard(...args) }))

import { randomBytes } from 'crypto'
import sharp from 'sharp'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { buildPostRecord, publishToBluesky } from '@/lib/platforms/bluesky/publisher'
import { isPreflightRejection } from '@/lib/platforms/common/error-parser'

const now = Math.floor(Date.now() / 1000)
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const ACCESS = `${b64({ alg: 'ES256K' })}.${b64({ exp: now + 3600 })}.sig`

const account = {
  id: 'acc1',
  workspaceId: 'ws',
  ownerId: 'u',
  platform: 'bluesky',
  accountId: 'did:plc:me',
  accountName: 'Me',
  accountHandle: 'me.bsky.social',
  pdsUrl: 'https://pds.example.com',
  accessToken: ACCESS,
  refreshToken: 'r',
  isActive: true,
  connectedAt: new Date(),
} as SocialAccount

const storageUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`

function post(text: string, mediaUrls: string[] = []): ScheduledPost {
  return { id: 'p1', content: { text, mediaUrls } } as unknown as ScheduledPost
}

const blob = (n: number, mimeType: string) => ({ $type: 'blob', ref: { $link: `bafy${n}` }, mimeType, size: 100 })

const fetchMock = jest.fn()
let blobs = 0
beforeEach(() => {
  for (const key of Object.keys(files)) delete files[key]
  fetchLinkCard.mockReset()
  fetchMock.mockReset()
  blobs = 0
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    switch (url.pathname) {
      case '/xrpc/com.atproto.identity.resolveHandle':
        return url.searchParams.get('handle') === 'friend.bsky.social' ? json({ did: 'did:plc:friend' }) : json({ error: 'InvalidRequest' }, 400)
      case '/xrpc/com.atproto.repo.uploadBlob':
        blobs += 1
        return json({ blob: blob(blobs, (init?.headers as Record<string, string>)['Content-Type']) })
      case '/xrpc/com.atproto.server.getServiceAuth':
        return json({ token: 'service-token' })
      case '/xrpc/app.bsky.video.uploadVideo':
        return json({ jobStatus: { jobId: 'job1', did: 'did:plc:me', state: 'JOB_STATE_ENCODING' } })
      case '/xrpc/app.bsky.video.getJobStatus':
        return json({ jobStatus: { jobId: 'job1', state: 'JOB_STATE_COMPLETED', blob: blob(99, 'video/mp4') } })
      case '/xrpc/com.atproto.repo.createRecord':
        return json({ uri: 'at://did:plc:me/app.bsky.feed.post/3kabc', cid: 'bafycid' })
      default:
        throw new Error(`unexpected fetch ${url}`)
    }
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

function sentRecord() {
  const call = fetchMock.mock.calls.find(([u]) => String(u).includes('com.atproto.repo.createRecord'))
  expect(call).toBeDefined()
  const body = JSON.parse(String(call![1].body))
  expect(body.repo).toBe('did:plc:me')
  expect(body.collection).toBe('app.bsky.feed.post')
  expect(String(call![0])).toBe('https://pds.example.com/xrpc/com.atproto.repo.createRecord')
  expect(call![1].headers.Authorization).toBe(`Bearer ${ACCESS}`)
  return body.record
}

describe('buildPostRecord', () => {
  it('omits empty facets and embed', () => {
    expect(buildPostRecord({ text: 'hi', createdAt: new Date('2026-10-22T10:00:00Z') })).toEqual({
      $type: 'app.bsky.feed.post',
      text: 'hi',
      createdAt: '2026-10-22T10:00:00.000Z',
    })
  })
})

describe('publishToBluesky', () => {
  it('text only: the text, its facets, no embed, and the bsky.app URL back', async () => {
    const result = await publishToBluesky(account, post('Hola @friend.bsky.social #launch'))
    const record = sentRecord()
    expect(record.$type).toBe('app.bsky.feed.post')
    expect(record.text).toBe('Hola @friend.bsky.social #launch')
    expect(record.embed).toBeUndefined()
    expect(record.facets.map((f: { features: Array<{ $type: string }> }) => f.features[0].$type)).toEqual([
      'app.bsky.richtext.facet#mention',
      'app.bsky.richtext.facet#tag',
    ])
    expect(record.facets[0].features[0].did).toBe('did:plc:friend')
    expect(fetchLinkCard).not.toHaveBeenCalled()
    expect(result).toEqual({
      postId: 'at://did:plc:me/app.bsky.feed.post/3kabc|bafycid',
      publishedUrl: 'https://bsky.app/profile/me.bsky.social/post/3kabc',
    })
  })

  it('link and no media: an external card with the thumbnail uploaded as a blob', async () => {
    const thumb = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#1185fe' } }).jpeg().toBuffer()
    fetchLinkCard.mockResolvedValue({
      uri: 'https://antwork.io/blog/x',
      title: 'A title',
      description: 'A description',
      image: { buffer: thumb, mimeType: 'image/jpeg', aspectRatio: { width: 40, height: 20 } },
    })
    await publishToBluesky(account, post('New post: https://antwork.io/blog/x'))
    const record = sentRecord()
    expect(fetchLinkCard).toHaveBeenCalledWith('https://antwork.io/blog/x')
    expect(record.embed).toEqual({
      $type: 'app.bsky.embed.external',
      external: { uri: 'https://antwork.io/blog/x', title: 'A title', description: 'A description', thumb: blob(1, 'image/jpeg') },
    })
    expect(record.facets[0].features[0]).toEqual({ $type: 'app.bsky.richtext.facet#link', uri: 'https://antwork.io/blog/x' })
  })

  it('a link whose page gives no card still publishes, with the link facet', async () => {
    fetchLinkCard.mockResolvedValue(null)
    await publishToBluesky(account, post('https://example.com/x'))
    const record = sentRecord()
    expect(record.embed).toBeUndefined()
    expect(record.facets).toHaveLength(1)
  })

  it('images: each uploaded, embedded with alt and aspect ratio, and no link card', async () => {
    const png = await sharp({ create: { width: 300, height: 200, channels: 4, background: '#ffffff' } }).png().toBuffer()
    files['ws/a.png'] = { buffer: png, contentType: 'image/png' }
    files['ws/b.png'] = { buffer: png, contentType: 'image/png' }
    await publishToBluesky(account, post('Two photos https://antwork.io', [storageUrl('ws/a.png'), storageUrl('ws/b.png')]))
    const record = sentRecord()
    expect(fetchLinkCard).not.toHaveBeenCalled()
    expect(record.embed).toEqual({
      $type: 'app.bsky.embed.images',
      images: [
        { alt: '', image: blob(1, 'image/png'), aspectRatio: { width: 300, height: 200 } },
        { alt: '', image: blob(2, 'image/png'), aspectRatio: { width: 300, height: 200 } },
      ],
    })
  })

  it('re-encodes an image over the 1,000,000-byte blob limit before uploading it', async () => {
    // Noise does not compress, so this PNG is ~3 MB.
    const noisy = await sharp(randomBytes(1000 * 1000 * 3), { raw: { width: 1000, height: 1000, channels: 3 } })
      .png()
      .toBuffer()
    expect(noisy.length).toBeGreaterThan(1_000_000)
    files['ws/big.png'] = { buffer: noisy, contentType: 'image/png' }
    await publishToBluesky(account, post('Big', [storageUrl('ws/big.png')]))
    const upload = fetchMock.mock.calls.find(([u]) => String(u).includes('uploadBlob'))!
    expect((upload[1].body as Uint8Array).length).toBeLessThanOrEqual(1_000_000)
    expect(upload[1].headers['Content-Type']).toBe('image/jpeg')
  })

  it('video: service auth for the PDS, the video service, and the processed blob embedded', async () => {
    files['ws/clip.mp4'] = { buffer: Buffer.from('not really an mp4'), contentType: 'video/mp4' }
    await publishToBluesky(account, post('Watch', [storageUrl('ws/clip.mp4')]))

    const auth = fetchMock.mock.calls.find(([u]) => String(u).includes('getServiceAuth'))!
    const authUrl = new URL(String(auth[0]))
    expect(authUrl.origin).toBe('https://pds.example.com')
    expect(authUrl.searchParams.get('aud')).toBe('did:web:pds.example.com')
    expect(authUrl.searchParams.get('lxm')).toBe('com.atproto.repo.uploadBlob')

    const upload = fetchMock.mock.calls.find(([u]) => String(u).includes('uploadVideo'))!
    expect(new URL(String(upload[0])).origin).toBe('https://video.bsky.app')
    expect(upload[1].headers.Authorization).toBe('Bearer service-token')
    expect(upload[1].headers['Content-Type']).toBe('video/mp4')
    // Streamed from storage with its exact size, never held whole (#2929).
    expect(upload[1].body).toBeInstanceOf(ReadableStream)
    expect(upload[1].duplex).toBe('half')
    const sent = Buffer.from(await new Response(upload[1].body).arrayBuffer())
    expect(upload[1].headers['Content-Length']).toBe(String(sent.length))

    expect(sentRecord().embed).toEqual({ $type: 'app.bsky.embed.video', video: blob(99, 'video/mp4') })
  }, 15_000)

  it('video from an account with no confirmed email: a content refusal, not a reconnect', async () => {
    files['ws/clip.mp4'] = { buffer: Buffer.from('not really an mp4'), contentType: 'video/mp4' }
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) =>
      new URL(String(input)).pathname === '/xrpc/app.bsky.video.uploadVideo'
        ? new Response(JSON.stringify({ jobStatus: { did: '', error: 'unconfirmed_email', jobId: '', state: '' } }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          })
        : base(input, init),
    )
    const err = await publishToBluesky(account, post('Watch', [storageUrl('ws/clip.mp4')])).catch((e) => e)
    expect(isPreflightRejection(err)).toBe(true)
    expect((err as Error).message).toContain('confirmed email')
    expect((err as Error).message).not.toContain('401')
  })

  it('refuses images and a video together before uploading anything', async () => {
    const err = await publishToBluesky(account, post('Mixed', [storageUrl('ws/a.jpg'), storageUrl('ws/b.mp4')])).catch((e) => e)
    expect(isPreflightRejection(err)).toBe(true)
    expect((err as Error).message).toContain('photos or one video')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses more than 300 graphemes before uploading anything', async () => {
    await expect(publishToBluesky(account, post('a'.repeat(301)))).rejects.toThrow(/300/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts 300 emoji, which are 600 UTF-16 units', async () => {
    await publishToBluesky(account, post('🦋'.repeat(300)))
    expect(sentRecord().text).toBe('🦋'.repeat(300))
  })
})
