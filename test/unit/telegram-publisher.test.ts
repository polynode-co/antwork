/**
 * What `publishToTelegram` sends to the Bot API for each kind of post (text,
 * one photo, one video, an album), what it refuses before sending anything,
 * and the delete and URL helpers that read the stored message ids back.
 */
const files: Record<string, { buffer: Buffer; contentType: string }> = {}
const accountUpdates: Array<{ id: string; data: Record<string, unknown> }> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({ update: async (data: Record<string, unknown>) => void accountUpdates.push({ id, data }) }),
    }),
  }),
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

import sharp from 'sharp'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { publishToTelegram } from '@/lib/platforms/telegram/publisher'
import { deleteFromTelegram } from '@/lib/platforms/telegram/deleter'
import { channelInputShape, decodeMessageIds, normalizeChannelRef, telegramPostUrl } from '@/lib/platforms/telegram/api'
import { addBotToChannelUrl } from '@/lib/platforms/telegram/channel-ref'
import { isPreflightRejection, parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'

const TOKEN = '123456789:AAbot-secret'
const account = {
  id: 'acc1',
  platform: 'telegram',
  accountId: '-1001234567890',
  accountName: 'Acme News',
  accountHandle: 'acmenews',
  isActive: true,
} as SocialAccount

const storageUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`
const post = (text: string, mediaUrls: string[] = []) =>
  ({ id: 'p1', content: { text, mediaUrls } }) as unknown as ScheduledPost

interface Sent {
  method: string
  json?: Record<string, unknown>
  form?: FormData
}
const sent: Sent[] = []
const fetchMock = jest.fn()
let nextId = 100

beforeAll(async () => {
  const jpeg = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#336699' } }).jpeg().toBuffer()
  const webp = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#996633' } }).webp().toBuffer()
  files['ws/media/a.jpg'] = { buffer: jpeg, contentType: 'image/jpeg' }
  files['ws/media/b.jpg'] = { buffer: jpeg, contentType: 'image/jpeg' }
  files['ws/media/c.webp'] = { buffer: webp, contentType: 'image/webp' }
  files['ws/media/clip.mp4'] = { buffer: Buffer.from('fake-mp4'), contentType: 'video/mp4' }
  files['ws/media/huge.mp4'] = { buffer: Buffer.alloc(50 * 1024 * 1024 + 1), contentType: 'video/mp4' }
})

beforeEach(() => {
  sent.length = 0
  nextId = 100
  fetchMock.mockReset()
  process.env.TELEGRAM_BOT_TOKEN = TOKEN
  global.fetch = fetchMock as unknown as typeof fetch
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    expect(url.startsWith(`https://api.telegram.org/bot${TOKEN}/`)).toBe(true)
    const method = url.split('/').pop()!
    const form = init?.body instanceof FormData ? init.body : undefined
    sent.push({ method, form, json: form ? undefined : JSON.parse(String(init?.body)) })
    const message = () => ({ message_id: nextId++, date: 0, chat: { id: -1001234567890, type: 'channel' } })
    if (method === 'sendMediaGroup') {
      const items = JSON.parse(String(form!.get('media')))
      return new Response(JSON.stringify({ ok: true, result: items.map(message) }))
    }
    if (method === 'deleteMessages') return new Response(JSON.stringify({ ok: true, result: true }))
    return new Response(JSON.stringify({ ok: true, result: message() }))
  })
})

afterAll(() => {
  delete process.env.TELEGRAM_BOT_TOKEN
})

describe('publishToTelegram', () => {
  it('sends text alone as a plain sendMessage to the channel id', async () => {
    const result = await publishToTelegram(account, post('Shipped *this* today https://antwork.io'))
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: 'sendMessage', json: { chat_id: '-1001234567890', text: 'Shipped *this* today https://antwork.io' } })
    expect(sent[0].json).not.toHaveProperty('parse_mode')
    expect(result).toEqual({ postId: '100', publishedUrl: 'https://t.me/acmenews/100' })
  })

  it('uploads one photo as multipart with the text as its caption', async () => {
    const result = await publishToTelegram(account, post('A caption', [storageUrl('ws/media/a.jpg')]))
    expect(sent.map((s) => s.method)).toEqual(['sendPhoto'])
    const form = sent[0].form!
    expect(form.get('chat_id')).toBe('-1001234567890')
    expect(form.get('caption')).toBe('A caption')
    const photo = form.get('photo') as File
    expect(photo.type).toBe('image/jpeg')
    expect(photo.name).toBe('a.jpg')
    expect(result?.postId).toBe('100')
  })

  it('re-encodes a WebP photo as JPEG', async () => {
    await publishToTelegram(account, post('', [storageUrl('ws/media/c.webp')]))
    const photo = sent[0].form!.get('photo') as File
    expect(photo.type).toBe('image/jpeg')
    expect(photo.name).toBe('c.jpg')
    expect(sent[0].form!.get('caption')).toBeNull()
  })

  it('uploads one video with sendVideo, streamable', async () => {
    await publishToTelegram(account, post('Watch', [storageUrl('ws/media/clip.mp4')]))
    expect(sent[0].method).toBe('sendVideo')
    expect(sent[0].form!.get('supports_streaming')).toBe('true')
    expect((sent[0].form!.get('video') as File).type).toBe('video/mp4')
  })

  it('sends 2-10 files as one album, the caption on the first, and stores every message id', async () => {
    const result = await publishToTelegram(
      account,
      post('Album', [storageUrl('ws/media/a.jpg'), storageUrl('ws/media/clip.mp4'), storageUrl('ws/media/b.jpg')]),
    )
    expect(sent.map((s) => s.method)).toEqual(['sendMediaGroup'])
    const form = sent[0].form!
    expect(JSON.parse(String(form.get('media')))).toEqual([
      { type: 'photo', media: 'attach://file0', caption: 'Album' },
      { type: 'video', media: 'attach://file1', supports_streaming: true },
      { type: 'photo', media: 'attach://file2' },
    ])
    expect(form.get('file1')).toBeInstanceOf(Blob)
    expect(result).toEqual({ postId: '100,101,102', publishedUrl: 'https://t.me/acmenews/100' })
  })

  it('refuses a caption over 1024 with media before uploading anything, but sends 4096 as text', async () => {
    const long = 'x'.repeat(1025)
    const error = await publishToTelegram(account, post(long, [storageUrl('ws/media/a.jpg')])).catch((e) => e)
    expect(isPreflightRejection(error)).toBe(true)
    expect(String(error.message)).toContain('1024')
    expect(sent).toHaveLength(0)

    await publishToTelegram(account, post('y'.repeat(4096)))
    expect(sent.map((s) => s.method)).toEqual(['sendMessage'])
    const over = await publishToTelegram(account, post('y'.repeat(4097))).catch((e) => e)
    expect(isPreflightRejection(over)).toBe(true)
  })

  it('refuses more than ten files and a video over the 50 MB bot limit', async () => {
    const eleven = Array.from({ length: 11 }, () => storageUrl('ws/media/a.jpg'))
    expect(isPreflightRejection(await publishToTelegram(account, post('x', eleven)).catch((e) => e))).toBe(true)
    const huge = await publishToTelegram(account, post('x', [storageUrl('ws/media/huge.mp4')])).catch((e) => e)
    expect(isPreflightRejection(huge)).toBe(true)
    expect(sent).toHaveLength(0)
  })

  it('reads a bot removed from the channel as a reconnect, and our own bad token as not the account', async () => {
    fetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ ok: false, error_code: 403, description: 'Forbidden: bot is not a member of the channel chat' }), { status: 403 }),
    )
    const kicked = await publishToTelegram(account, post('hi')).catch((e) => e)
    const parsed = parsePlatformError(kicked, 'telegram', 'Acme News')
    // 401, so the publish route flags the account at once (a 403 is left
    // unflagged there, and the account read Healthy until 03:00).
    expect(parsed.statusCode).toBe(401)
    expect(parsed.actionableAdvice).toContain('administrator')

    fetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: need administrator rights in the channel chat' }), { status: 400 }),
    )
    expect(parsePlatformError(await publishToTelegram(account, post('hi')).catch((e) => e), 'telegram').statusCode).toBe(401)

    fetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ ok: false, error_code: 401, description: 'Unauthorized' }), { status: 401 }),
    )
    const ours = parsePlatformError(await publishToTelegram(account, post('hi')).catch((e) => e), 'telegram')
    // No status: not a reconnect, retried, and filed as ours (unrecognised).
    expect(ours.statusCode).toBeUndefined()
    expect(wasRecognised(ours)).toBe(false)
  })
})

describe('deleteFromTelegram', () => {
  it('deletes every message of an album in one call', async () => {
    await deleteFromTelegram(account, '100,101,102')
    expect(sent).toEqual([{ method: 'deleteMessages', json: { chat_id: '-1001234567890', message_ids: [100, 101, 102] } }])
  })

  it('treats a message already gone as deleted, and explains the 48-hour window', async () => {
    fetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: message to delete not found' }), { status: 400 }),
    )
    await expect(deleteFromTelegram(account, '100')).resolves.toBeUndefined()
    fetchMock.mockImplementationOnce(async () =>
      new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: message can't be deleted" }), { status: 400 }),
    )
    await expect(deleteFromTelegram(account, '100')).rejects.toThrow('48 hours')
  })
})

describe('channel refs and post URLs', () => {
  it('normalizes what people type into a chat_id', () => {
    expect(normalizeChannelRef('@AcmeNews')).toBe('@AcmeNews')
    expect(normalizeChannelRef('acme_news')).toBe('@acme_news')
    expect(normalizeChannelRef('https://t.me/acmenews/')).toBe('@acmenews')
    expect(normalizeChannelRef('telegram.me/acmenews')).toBe('@acmenews')
    expect(normalizeChannelRef(' -1001234567890 ')).toBe('-1001234567890')
    expect(normalizeChannelRef('t.me/+AbCdEf')).toBeNull()
    expect(normalizeChannelRef('-12345')).toBeNull()
    expect(normalizeChannelRef('1abc')).toBeNull()
  })

  it('takes the other forms people paste', () => {
    expect(normalizeChannelRef('https://t.me/s/acmenews')).toBe('@acmenews')
    expect(normalizeChannelRef('https://t.me/acmenews/123')).toBe('@acmenews')
    expect(normalizeChannelRef('t.me/acmenews?start=x')).toBe('@acmenews')
    expect(normalizeChannelRef('telegram.dog/acmenews')).toBe('@acmenews')
    expect(normalizeChannelRef('https://web.telegram.org/a/#-1001234567890')).toBe('-1001234567890')
    expect(normalizeChannelRef('https://web.telegram.org/k/#-1234567890')).toBe('-1001234567890')
    expect(normalizeChannelRef('https://web.telegram.org/k/#@acmenews')).toBe('@acmenews')
    expect(normalizeChannelRef('-100 1234 567890')).toBe('-1001234567890')
    expect(normalizeChannelRef('\u22121001234567890')).toBe('-1001234567890')
    expect(normalizeChannelRef('1001234567890')).toBe('-1001234567890')
  })

  it('names the shape of a refused input, never keeping the text', () => {
    expect(channelInputShape('https://t.me/+AbCdEfGhIj')).toBe('invite_link')
    expect(channelInputShape('t.me/joinchat/AbCdEf')).toBe('invite_link')
    expect(channelInputShape('Acme News Daily')).toBe('channel_title')
    expect(channelInputShape('Noticias Ñandú')).toBe('channel_title')
    expect(channelInputShape('https://instagram.com/acme')).toBe('other_link')
    expect(channelInputShape('ab')).toBe('other')
  })

  it('links to Telegram\'s add-to-channel picker with only the rights Antwork uses', () => {
    expect(addBotToChannelUrl('@antwork_bot')).toBe(
      'https://t.me/antwork_bot?startchannel&admin=post_messages+delete_messages',
    )
    expect(addBotToChannelUrl('antwork_bot')).toBe(
      'https://t.me/antwork_bot?startchannel&admin=post_messages+delete_messages',
    )
    expect(addBotToChannelUrl('bad name')).toBeNull()
    expect(addBotToChannelUrl('x')).toBeNull()
  })

  it('links a public channel by username and a private one through t.me/c', () => {
    expect(decodeMessageIds('100,101')).toEqual([100, 101])
    expect(telegramPostUrl(account, '100,101')).toBe('https://t.me/acmenews/100')
    expect(telegramPostUrl({ accountHandle: '', accountId: '-1009876543210' }, '7')).toBe('https://t.me/c/9876543210/7')
    expect(constructPlatformUrl('telegram', '42', account)).toBe('https://t.me/acmenews/42')
  })
})

describe('a group Telegram upgraded to a supergroup', () => {
  it('sends to the new id and keeps the account on it', async () => {
    accountUpdates.length = 0
    fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body))
      if (body.chat_id === '-123456789') {
        return new Response(
          JSON.stringify({ ok: false, error_code: 400, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -1009998887776 } }),
          { status: 400 },
        )
      }
      sent.push({ method: String(input).split('/').pop()!, json: body })
      return new Response(JSON.stringify({ ok: true, result: { message_id: 7, date: 0, chat: { id: -1009998887776, type: 'supergroup' } } }))
    })
    const group = { ...account, accountId: '-123456789', accountHandle: '' } as SocialAccount
    const out = await publishToTelegram(group, post('hello group'))
    expect(sent.at(-1)?.json).toMatchObject({ chat_id: '-1009998887776', text: 'hello group' })
    expect(out?.publishedUrl).toBe('https://t.me/c/9998887776/7')
    expect(accountUpdates).toEqual([{ id: 'acc1', data: { accountId: '-1009998887776' } }])
  })
})
