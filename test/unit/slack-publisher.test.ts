/**
 * What `publishToSlack` sends to Slack's Web API for a text post and a post
 * with files (one message either way, as the connecting person), what it
 * refuses before sending anything, how Slack's error codes read to the
 * publish route, and the delete and URL helpers.
 */
import { Readable } from 'node:stream'

const files: Record<string, { buffer: Buffer; contentType: string }> = {}
jest.mock('@/lib/firebase-admin', () => ({
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        exists: async () => [path in files],
        getMetadata: async () => [{ contentType: files[path].contentType, size: String(files[path].buffer.length) }],
        createReadStream: () => Readable.from([files[path].buffer]),
      }),
    }),
  }),
}))

import type { ScheduledPost, SocialAccount } from '@/types/database'
import { publishToSlack } from '@/lib/platforms/slack/publisher'
import { deleteFromSlack } from '@/lib/platforms/slack/deleter'
import { decodeSlackPostId, slackMessageUrl } from '@/lib/platforms/slack/api'
import { isPreflightRejection, parsePlatformError, wasRecognised } from '@/lib/platforms/common/error-parser'
import { constructPlatformUrl } from '@/lib/platforms/common/url-constructor'

const account = {
  id: 'acc1',
  platform: 'slack',
  accountId: 'C123',
  accountName: '#launch · Acme',
  accountHandle: '',
  accessToken: 'xoxp-user',
  slackTeamUrl: 'https://acme.slack.com/',
  slackChannelName: 'launch',
  isActive: true,
} as SocialAccount

const storageUrl = (path: string) => `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(path)}?alt=media&token=t`
const post = (text: string, mediaUrls: string[] = []) => ({ id: 'p1', content: { text, mediaUrls } }) as unknown as ScheduledPost

interface Call {
  method: string
  body: Record<string, string>
}
const calls: Call[] = []
const uploads: Array<{ url: string; bytes: string; type: string | null }> = []
const fetchMock = jest.fn()
/** Answers by method; override one to make Slack refuse it. */
let answers: Record<string, Record<string, unknown>>
let shareAfter = 0

beforeAll(() => {
  files['ws/media/a.jpg'] = { buffer: Buffer.from('jpeg-bytes'), contentType: 'image/jpeg' }
  files['ws/media/clip.mp4'] = { buffer: Buffer.from('mp4-bytes'), contentType: 'video/mp4' }
  files['ws/media/notes.pdf'] = { buffer: Buffer.from('pdf'), contentType: 'application/pdf' }
})

beforeEach(() => {
  calls.length = 0
  uploads.length = 0
  shareAfter = 0
  answers = {
    'chat.postMessage': { ok: true, channel: 'C123', ts: '1730700000.123456' },
    'chat.getPermalink': { ok: true, permalink: 'https://acme.slack.com/archives/C123/p1730700000123456' },
    'files.completeUploadExternal': { ok: true, files: [{ id: 'F1' }] },
    'chat.delete': { ok: true },
    'files.delete': { ok: true },
  }
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
  let fileN = 0
  let infoCalls = 0
  fetchMock.mockImplementation(async (input: string | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.startsWith('https://files.slack.com/upload/')) {
      uploads.push({
        url,
        bytes: Buffer.from(await new Response(init?.body as BodyInit).arrayBuffer()).toString(),
        type: (init?.headers as Record<string, string>)['content-type'],
      })
      return new Response('OK')
    }
    expect(url.startsWith('https://slack.com/api/')).toBe(true)
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer xoxp-user')
    const method = url.slice('https://slack.com/api/'.length)
    const raw = String(init?.body ?? '')
    const body = raw.startsWith('{') ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw))
    calls.push({ method, body })
    if (method === 'files.getUploadURLExternal') {
      fileN += 1
      return Response.json({ ok: true, upload_url: `https://files.slack.com/upload/v1/F${fileN}`, file_id: `F${fileN}` })
    }
    if (method === 'files.info') {
      infoCalls += 1
      const shares = infoCalls > shareAfter ? { public: { C123: [{ ts: '1730700001.000200' }] } } : {}
      return Response.json({ ok: true, file: { id: body.file, shares } })
    }
    return Response.json(answers[method] ?? { ok: false, error: 'unknown_method' })
  })
})

describe('publishToSlack', () => {
  it('posts text alone with chat.postMessage, as the user, with Slack control characters escaped', async () => {
    const result = await publishToSlack(account, post('Ship it <!channel> & thanks > all'))
    expect(calls.map((c) => c.method)).toEqual(['chat.postMessage', 'chat.getPermalink'])
    expect(calls[0].body).toEqual({ channel: 'C123', text: 'Ship it &lt;!channel&gt; &amp; thanks &gt; all' })
    // No bot identity: no as_user, username or icon override.
    expect(calls[0].body).not.toHaveProperty('as_user')
    expect(calls[0].body).not.toHaveProperty('username')
    expect(result).toEqual({ postId: '1730700000.123456', publishedUrl: 'https://acme.slack.com/archives/C123/p1730700000123456' })
  })

  it('sends text and files as one message: upload each, then complete with the text as the comment', async () => {
    const result = await publishToSlack(account, post('Launch day', [storageUrl('ws/media/a.jpg'), storageUrl('ws/media/clip.mp4')]))
    expect(calls.map((c) => c.method)).toEqual([
      'files.getUploadURLExternal',
      'files.getUploadURLExternal',
      'files.completeUploadExternal',
      'files.info',
      'chat.getPermalink',
    ])
    expect(calls[0].body).toEqual({ filename: 'a.jpg', length: '10' })
    expect(uploads).toEqual([
      { url: 'https://files.slack.com/upload/v1/F1', bytes: 'jpeg-bytes', type: 'image/jpeg' },
      { url: 'https://files.slack.com/upload/v1/F2', bytes: 'mp4-bytes', type: 'video/mp4' },
    ])
    const complete = calls[2].body
    expect(complete.channel_id).toBe('C123')
    expect(complete.initial_comment).toBe('Launch day')
    expect(JSON.parse(complete.files)).toEqual([
      { id: 'F1', title: 'a.jpg' },
      { id: 'F2', title: 'clip.mp4' },
    ])
    expect(calls[4].body).toEqual({ channel: 'C123', message_ts: '1730700001.000200' })
    expect(result?.postId).toBe('1730700001.000200|F1,F2')
  })

  it('waits for Slack to record the share, and publishes without a link if it never does', async () => {
    shareAfter = 1
    const later = await publishToSlack(account, post('', [storageUrl('ws/media/a.jpg')]))
    expect(calls.filter((c) => c.method === 'files.info')).toHaveLength(2)
    expect(later?.postId).toBe('1730700001.000200|F1')

    shareAfter = 99
    jest.useFakeTimers()
    try {
      const pending = publishToSlack(account, post('', [storageUrl('ws/media/a.jpg')]))
      await jest.runAllTimersAsync()
      const result = await pending
      // The second upload of this test: F2.
      expect(result).toEqual({ postId: '|F2', publishedUrl: undefined })
    } finally {
      jest.useRealTimers()
    }
  })

  it('refuses before sending anything: too long, more than ten files, a file Slack posts are not, an empty post', async () => {
    const refusals = [
      post('x'.repeat(4001)),
      post('hi', Array.from({ length: 11 }, () => storageUrl('ws/media/a.jpg'))),
      post('hi', [storageUrl('ws/media/notes.pdf')]),
      post('hi', ['https://cdn.example.com/a.jpg']),
      post('   '),
    ]
    for (const p of refusals) {
      const error = await publishToSlack(account, p).catch((e) => e)
      expect(isPreflightRejection(error)).toBe(true)
    }
    expect(calls).toEqual([])
    // 4,000 is allowed.
    await expect(publishToSlack(account, post('x'.repeat(4000)))).resolves.toBeDefined()
  })

  it.each([
    ['token_revoked', 401, /no longer works/],
    ['invalid_auth', 401, /Reconnect Slack/],
    ['account_inactive', 401, /Reconnect Slack/],
    ['missing_scope', 403, /missing a permission/],
    ['channel_not_found', 400, /no longer a member/],
    ['not_in_channel', 400, /no longer a member/],
    ['is_archived', 400, /archived/],
    ['restricted_action', 400, /settings don't let you post/],
    ['ratelimited', 429, /limiting requests/],
  ])('reads Slack’s %s as a recognised (%i) outcome with advice, never an $exception', async (code, status, advice) => {
    answers['chat.postMessage'] = { ok: false, error: code }
    const error = await publishToSlack(account, post('hi')).catch((e) => e)
    expect(error.message).toBe(`Slack chat.postMessage failed (${status}): ${code}`)
    const parsed = parsePlatformError(error, 'slack')
    expect(parsed.statusCode).toBe(status)
    expect(parsed.actionableAdvice).toMatch(advice)
    expect(wasRecognised(parsed)).toBe(true)
  })

  it('refuses the file upload with the workspace’s reason', async () => {
    answers['files.completeUploadExternal'] = { ok: false, error: 'file_uploads_except_images_disabled' }
    const error = await publishToSlack(account, post('hi', [storageUrl('ws/media/clip.mp4')])).catch((e) => e)
    const parsed = parsePlatformError(error, 'slack')
    expect(parsed.statusCode).toBe(400)
    expect(parsed.actionableAdvice).toMatch(/doesn't let you upload/)
  })

  it('is a dead connection without a token', async () => {
    const error = await publishToSlack({ ...account, accessToken: '' }, post('hi')).catch((e) => e)
    expect(parsePlatformError(error, 'slack').statusCode).toBe(401)
  })
})

describe('deleteFromSlack', () => {
  it('deletes the message and every file uploaded with it', async () => {
    await deleteFromSlack(account, '1730700001.000200|F1,F2')
    expect(calls.map((c) => [c.method, c.body])).toEqual([
      ['chat.delete', { channel: 'C123', ts: '1730700001.000200' }],
      ['files.delete', { file: 'F1' }],
      ['files.delete', { file: 'F2' }],
    ])
  })

  it('counts a message already gone as deleted, and explains a workspace that forbids it', async () => {
    answers['chat.delete'] = { ok: false, error: 'message_not_found' }
    await expect(deleteFromSlack(account, '1730700000.123456')).resolves.toBeUndefined()
    answers['chat.delete'] = { ok: false, error: 'cant_delete_message' }
    await expect(deleteFromSlack(account, '1730700000.123456')).rejects.toThrow(/Ask a Slack admin/)
  })
})

describe('the post id and its link', () => {
  it('round-trips the ts and the file ids', () => {
    expect(decodeSlackPostId('1730700001.000200|F1,F2')).toEqual({ ts: '1730700001.000200', fileIds: ['F1', 'F2'] })
    expect(decodeSlackPostId('1730700000.123456')).toEqual({ ts: '1730700000.123456', fileIds: [] })
  })

  it('builds the archives permalink from the team URL, and nothing from an unknown host', () => {
    expect(slackMessageUrl(account, '1730700001.000200|F1')).toBe('https://acme.slack.com/archives/C123/p1730700001000200')
    expect(constructPlatformUrl('slack', '1730700001.000200', account)).toBe('https://acme.slack.com/archives/C123/p1730700001000200')
    expect(slackMessageUrl({ ...account, slackTeamUrl: 'https://evil.example.com/' }, '1.2')).toBeNull()
    expect(slackMessageUrl(account, '|F1')).toBeNull()
  })
})
