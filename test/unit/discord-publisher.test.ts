/**
 * Discord channel webhooks: what a pasted URL may be, what `publishToDiscord`
 * sends to `POST …?wait=true`, and how delete and the health probe read
 * Discord's answers. `fetch` is mocked; no request leaves the test.
 */
const files: Record<string, { buffer: Buffer; contentType: string }> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({ collection: () => ({ doc: () => ({ update: jest.fn() }) }) }),
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        exists: async () => [path in files],
        download: async () => [files[path].buffer],
        getMetadata: async () => [{ contentType: files[path].contentType, size: String(files[path].buffer.length) }],
      }),
    }),
  }),
}))

import type { ScheduledPost, SocialAccount } from '@/types/database'
import {
  DiscordApiError,
  buildExecutePayload,
  isWebhookAlive,
  messageUrl,
  parseWebhookUrl,
} from '@/lib/platforms/discord/api'
import { publishToDiscord } from '@/lib/platforms/discord/publisher'
import { deleteFromDiscord } from '@/lib/platforms/discord/deleter'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'
import { isPreflightRejection, parsePlatformError } from '@/lib/platforms/common/error-parser'

const ID = '1234567890123456789'
const TOKEN = 'abcDEF_123-' + 'x'.repeat(57)

const account = {
  id: 'acc1',
  workspaceId: 'ws',
  ownerId: 'u',
  platform: 'discord',
  accountId: ID,
  accountName: 'Antwork',
  accountHandle: 'Antwork',
  accessToken: TOKEN,
  discordChannelId: '222',
  discordGuildId: '111',
  isActive: true,
  connectedAt: new Date(),
} as SocialAccount

const storageUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`

function post(text: string, mediaUrls: string[] = []): ScheduledPost {
  return { id: 'p1', content: { text, mediaUrls } } as unknown as ScheduledPost
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = jest.fn()
beforeEach(() => {
  for (const key of Object.keys(files)) delete files[key]
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

describe('parseWebhookUrl', () => {
  it.each([
    `https://discord.com/api/webhooks/${ID}/${TOKEN}`,
    `https://discordapp.com/api/webhooks/${ID}/${TOKEN}`,
    `https://canary.discord.com/api/webhooks/${ID}/${TOKEN}`,
    `https://ptb.discord.com/api/v10/webhooks/${ID}/${TOKEN}/`,
    `  https://discord.com/api/webhooks/${ID}/${TOKEN}\n`,
  ])('accepts %s', (url) => {
    expect(parseWebhookUrl(url)).toEqual({ id: ID, token: TOKEN })
  })

  it.each([
    ['plain http', `http://discord.com/api/webhooks/${ID}/${TOKEN}`],
    ['another host', `https://evil.example.com/api/webhooks/${ID}/${TOKEN}`],
    ['a lookalike suffix', `https://discord.com.evil.example/api/webhooks/${ID}/${TOKEN}`],
    ['a lookalike prefix', `https://notdiscord.com/api/webhooks/${ID}/${TOKEN}`],
    ['userinfo', `https://discord.com@169.254.169.254/api/webhooks/${ID}/${TOKEN}`],
    ['a port', `https://discord.com:8443/api/webhooks/${ID}/${TOKEN}`],
    ['a query', `https://discord.com/api/webhooks/${ID}/${TOKEN}?thread_id=1`],
    ['a fragment', `https://discord.com/api/webhooks/${ID}/${TOKEN}#x`],
    ['a path after the token', `https://discord.com/api/webhooks/${ID}/${TOKEN}/messages/1`],
    ['a non-numeric id', `https://discord.com/api/webhooks/abc/${TOKEN}`],
    ['no token', `https://discord.com/api/webhooks/${ID}`],
    ['a channel link', 'https://discord.com/channels/111/222'],
  ])('refuses %s', (_label, url) => {
    expect(parseWebhookUrl(url)).toBeNull()
  })
})

describe('buildExecutePayload', () => {
  it('never lets a post ping @everyone, @here or a role', () => {
    expect(buildExecutePayload('@everyone we shipped', [])).toEqual({
      content: '@everyone we shipped',
      allowed_mentions: { parse: [] },
    })
  })

  it('references each file by its index', () => {
    expect(buildExecutePayload('x', [{ filename: '1.png' }, { filename: '2.mp4' }]).attachments).toEqual([
      { id: 0, filename: '1.png' },
      { id: 1, filename: '2.mp4' },
    ])
  })
})

describe('publishToDiscord', () => {
  it('posts text as JSON to discord.com with wait=true and links the message', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: '999', channel_id: '222' }))
    const out = await publishToDiscord(account, post('Hello channel'))

    expect(out).toEqual({ postId: '999', publishedUrl: 'https://discord.com/channels/111/222/999' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`https://discord.com/api/v10/webhooks/${ID}/${TOKEN}?wait=true`)
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('error')
    expect(JSON.parse(init.body)).toEqual({ content: 'Hello channel', allowed_mentions: { parse: [] } })
  })

  it('sends attachments as multipart files[n] with payload_json', async () => {
    files['ws/a.png'] = { buffer: Buffer.from('png-bytes'), contentType: 'image/png' }
    files['ws/b.mp4'] = { buffer: Buffer.from('mp4-bytes'), contentType: 'video/mp4' }
    fetchMock.mockResolvedValueOnce(json({ id: '999', channel_id: '222' }))

    await publishToDiscord(account, post('With media', [storageUrl('ws/a.png'), storageUrl('ws/b.mp4')]))

    const form = fetchMock.mock.calls[0][1].body as FormData
    expect(form).toBeInstanceOf(FormData)
    expect(JSON.parse(String(form.get('payload_json')))).toEqual({
      content: 'With media',
      allowed_mentions: { parse: [] },
      attachments: [
        { id: 0, filename: '1.png' },
        { id: 1, filename: '2.mp4' },
      ],
    })
    const first = form.get('files[0]') as File
    expect(first.name).toBe('1.png')
    expect(first.type).toBe('image/png')
    expect((form.get('files[1]') as File).type).toBe('video/mp4')
  })

  it('refuses a file over 10 MB before calling Discord', async () => {
    files['ws/big.mp4'] = { buffer: Buffer.alloc(10 * 1024 * 1024 + 1), contentType: 'video/mp4' }
    const error = await publishToDiscord(account, post('Big', [storageUrl('ws/big.mp4')])).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(error.message).toContain('10 MB')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses more than ten attachments', async () => {
    const urls = Array.from({ length: 11 }, (_, i) => storageUrl(`ws/${i}.png`))
    const error = await publishToDiscord(account, post('Many', urls)).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses text over 2000 characters', async () => {
    await expect(publishToDiscord(account, post('a'.repeat(2001)))).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reads a deleted webhook as a reconnect, never leaking the token', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'Unknown Webhook', code: 10015 }, 404))
    const error = await publishToDiscord(account, post('Hello')).catch((e) => e)
    const parsed = parsePlatformError(error, 'discord')
    expect(parsed.statusCode).toBe(401)
    expect(parsed.actionableAdvice).toContain('reconnect')
    expect(error.message).not.toContain(TOKEN)
  })

  it('reads a rate limit as transient', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'You are being rate limited.', retry_after: 2.5, global: false }, 429))
    const error = await publishToDiscord(account, post('Hello')).catch((e) => e)
    expect(parsePlatformError(error, 'discord').statusCode).toBe(429)
  })

  it('explains Discord refusing the request as too large', () => {
    const parsed = parsePlatformError(new DiscordApiError(413, 40005, 'Request entity too large'), 'discord')
    expect(parsed.actionableAdvice).toContain('10 MB')
  })
})

describe('deleteFromDiscord', () => {
  it('deletes the message through the webhook', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await deleteFromDiscord(account, '999')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`https://discord.com/api/v10/webhooks/${ID}/${TOKEN}/messages/999`)
    expect(init.method).toBe('DELETE')
  })

  it('treats a message already gone as deleted', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'Unknown Message', code: 10008 }, 404))
    await expect(deleteFromDiscord(account, '999')).resolves.toBeUndefined()
  })

  it('rethrows anything else', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'Unknown Webhook', code: 10015 }, 404))
    await expect(deleteFromDiscord(account, '999')).rejects.toBeInstanceOf(DiscordApiError)
  })
})

describe('isWebhookAlive', () => {
  const creds = { id: ID, token: TOKEN }

  it('is alive when Discord answers the webhook', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: ID, type: 1, channel_id: '222', guild_id: '111', name: 'Antwork' }))
    expect(await isWebhookAlive(creds)).toBe(true)
  })

  it.each([401, 404])('is dead on %s', async (status) => {
    fetchMock.mockResolvedValueOnce(json({ message: 'Unknown Webhook', code: 10015 }, status))
    expect(await isWebhookAlive(creds)).toBe(false)
  })

  it('is not condemned by an outage or a network error', async () => {
    fetchMock.mockResolvedValueOnce(json({ message: 'oops' }, 503))
    expect(await isWebhookAlive(creds)).toBe(true)
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    expect(await isWebhookAlive(creds)).toBe(true)
  })
})

describe('message links', () => {
  it('builds the channel link from the stored server and channel', () => {
    expect(constructPlatformUrl('discord', '999', account)).toBe('https://discord.com/channels/111/222/999')
    expect(messageUrl(null, '222', '999')).toBeNull()
  })
})
