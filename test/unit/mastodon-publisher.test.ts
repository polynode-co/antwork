/**
 * What `publishToMastodon` sends: media through `/api/v2/media` (polled while
 * the server processes it), then one status, with an idempotency key.
 */
const files: Record<string, { buffer: Buffer; contentType: string }> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({}),
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        exists: async () => [path in files],
        download: async () => [files[path].buffer],
        getMetadata: async () => [{ contentType: files[path].contentType }],
      }),
    }),
  }),
}))
jest.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))

import type { ScheduledPost, SocialAccount } from '@/types/database'
import { buildStatusBody, publishToMastodon, uploadMedia } from '@/lib/platforms/mastodon/publisher'
import { deleteFromMastodon } from '@/lib/platforms/mastodon/deleter'
import { fetchMastodonMetrics } from '@/lib/platforms/mastodon/metrics'
import { fetchMastodonFollowers } from '@/lib/platforms/mastodon/followers'
import { isPreflightRejection, parsePlatformError } from '@/lib/platforms/common/error-parser'

const account = {
  id: 'acc1',
  workspaceId: 'ws',
  ownerId: 'u',
  platform: 'mastodon',
  accountId: 'm.example:109',
  accountName: 'Me',
  accountHandle: 'me@m.example',
  instanceUrl: 'https://m.example',
  maxCharacters: 500,
  accessToken: 'tok',
  isActive: true,
  connectedAt: new Date(),
} as SocialAccount

const storageUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`

function post(text: string, mediaUrls: string[] = []): ScheduledPost {
  return { id: 'p1', content: { text, mediaUrls } } as unknown as ScheduledPost
}

const fetchMock = jest.fn()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let uploads = 0
let polls = 0

beforeEach(() => {
  for (const key of Object.keys(files)) delete files[key]
  uploads = 0
  polls = 0
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    expect(url.origin).toBe('https://m.example')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok')
    if (url.pathname === '/api/v2/media') {
      uploads += 1
      const file = (init?.body as FormData).get('file') as File
      // Images are ready at once; a video comes back 202 and is processed.
      return file.type.startsWith('video/')
        ? json({ id: `m${uploads}`, type: 'video', url: null }, 202)
        : json({ id: `m${uploads}`, type: 'image', url: 'https://files.m.example/i.png' })
    }
    if (url.pathname.startsWith('/api/v1/media/')) {
      polls += 1
      return polls < 2 ? json({ id: 'm1', url: null }, 206) : json({ id: 'm1', url: 'https://files.m.example/v.mp4' })
    }
    if (url.pathname === '/api/v1/statuses') {
      return json({ id: '1131', url: 'https://m.example/@me/1131', uri: 'https://m.example/users/me/statuses/1131' })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
  global.fetch = fetchMock as unknown as typeof fetch
})

function sentStatus() {
  const call = fetchMock.mock.calls.find(([u]) => new URL(String(u)).pathname === '/api/v1/statuses')
  expect(call).toBeDefined()
  return { body: JSON.parse(String(call![1].body)), headers: call![1].headers as Record<string, string> }
}

describe('publishToMastodon', () => {
  it('posts a text status, public, with an idempotency key from the post id', async () => {
    const result = await publishToMastodon(account, post('Hello fediverse'))
    expect(result).toEqual({ postId: '1131', publishedUrl: 'https://m.example/@me/1131' })
    const { body, headers } = sentStatus()
    expect(body).toEqual({ status: 'Hello fediverse', visibility: 'public' })
    expect(headers['Idempotency-Key']).toBe('antwork-p1')
  })

  // A shared `antwork-undefined` key made Mastodon answer every later post
  // with the first one (live test, 2026-10-24).
  it('sends no idempotency key for a post without an id', async () => {
    const noId = { content: { text: 'No id' } } as unknown as ScheduledPost
    await publishToMastodon(account, noId)
    expect(sentStatus().headers['Idempotency-Key']).toBeUndefined()
  })

  it('uploads images first and attaches their ids', async () => {
    files['ws/a.png'] = { buffer: Buffer.from('png'), contentType: 'image/png' }
    files['ws/b.jpg'] = { buffer: Buffer.from('jpg'), contentType: 'image/jpeg' }
    await publishToMastodon(account, post('Two', [storageUrl('ws/a.png'), storageUrl('ws/b.jpg')]))
    expect(sentStatus().body.media_ids).toEqual(['m1', 'm2'])
  })

  it('waits for a video to finish processing before posting', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
    try {
      files['ws/v.mp4'] = { buffer: Buffer.from('mp4'), contentType: 'video/mp4' }
      const pending = publishToMastodon(account, post('Clip', [storageUrl('ws/v.mp4')]))
      await jest.advanceTimersByTimeAsync(5_000)
      await pending
    } finally {
      jest.useRealTimers()
    }
    expect(polls).toBe(2)
    expect(sentStatus().body.media_ids).toEqual(['m1'])
  })

  it('refuses photos with a video, before uploading anything', async () => {
    files['ws/a.png'] = { buffer: Buffer.from('png'), contentType: 'image/png' }
    files['ws/v.mp4'] = { buffer: Buffer.from('mp4'), contentType: 'video/mp4' }
    const error = await publishToMastodon(account, post('Mixed', [storageUrl('ws/a.png'), storageUrl('ws/v.mp4')])).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('holds the text to the server\'s own limit', async () => {
    await expect(publishToMastodon({ ...account, maxCharacters: 100 } as SocialAccount, post('a'.repeat(150)))).rejects.toThrow(
      /at most 100 characters/,
    )
    await expect(publishToMastodon({ ...account, maxCharacters: 1000 } as SocialAccount, post('a'.repeat(800)))).resolves.toBeDefined()
  })

  it('reads a revoked token as a reconnect', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'The access token is invalid' }, 401))
    const error = await publishToMastodon(account, post('Hi')).catch((e) => e)
    expect(parsePlatformError(error, 'mastodon').actionableAdvice).toMatch(/reconnect/i)
  })

  it('gives up on media that never finishes processing', async () => {
    fetchMock.mockImplementation(async (input: string | URL) => {
      const url = new URL(String(input))
      if (url.pathname === '/api/v2/media') return json({ id: 'm9', url: null }, 202)
      return json({ id: 'm9', url: null }, 206)
    })
    await expect(
      uploadMedia('https://m.example', 'tok', { kind: 'video', buffer: Buffer.from('x'), contentType: 'video/mp4', name: 'v.mp4' }, { pollIntervalMs: 1, timeoutMs: 5 }),
    ).rejects.toThrow(/timed out \(504\)/)
  })
})

describe('buildStatusBody', () => {
  it('leaves media_ids out of a text post', () => {
    expect(buildStatusBody({ text: 'x', mediaIds: [] })).toEqual({ status: 'x', visibility: 'public' })
  })
})

describe('delete, metrics, followers', () => {
  it('deletes the status, and a status already gone is deleted', async () => {
    fetchMock.mockResolvedValueOnce(json({}))
    await deleteFromMastodon(account, '1131')
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE')
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://m.example/api/v1/statuses/1131')
    fetchMock.mockResolvedValueOnce(json({ error: 'Record not found' }, 404))
    await expect(deleteFromMastodon(account, '1131')).resolves.toBeUndefined()
  })

  it('reads favourites, replies and boosts', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: '1131', favourites_count: 7, replies_count: 2, reblogs_count: 3 }))
    expect(await fetchMastodonMetrics(account, '1131')).toEqual({ likes: 7, comments: 2, shares: 3, impressions: 0 })
  })

  it('marks a deleted post unreadable instead of zero', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Record not found' }, 404))
    const result = await fetchMastodonMetrics(account, '1131')
    expect(result.unavailableReason).toBe('not_found')
  })

  it('reads followers from verify_credentials', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: '109', username: 'me', acct: 'me', followers_count: 42 }))
    expect(await fetchMastodonFollowers(account)).toEqual({ state: 'measured', followers: 42 })
    fetchMock.mockResolvedValueOnce(json({ error: 'The access token is invalid' }, 401))
    expect(await fetchMastodonFollowers(account)).toEqual({ state: 'unreadable', reason: 'token_expired' })
  })
})
