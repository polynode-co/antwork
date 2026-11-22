/**
 * The requests each platform's live edit sends. `fetch` is mocked: no real
 * platform is called.
 */

import type { SocialAccount } from '@/types/database'
import { editOnLinkedIn } from '@/lib/platforms/linkedin/editor'
import { editOnFacebook } from '@/lib/platforms/facebook/editor'
import { editOnPinterest } from '@/lib/platforms/pinterest/editor'
import { isPinterestAppAccessRefused } from '@/lib/platforms/common/error-parser'
import { editOnDiscord } from '@/lib/platforms/discord/editor'
import { editOnMastodon } from '@/lib/platforms/mastodon/editor'
import { editOnGoogleBusiness } from '@/lib/platforms/google-business/editor'

jest.mock('@/lib/platforms/common/token-utils', () => ({ ensureValidToken: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/google-business/api', () => ({
  MY_BUSINESS_V4_BASE: 'https://mybusiness.googleapis.com/v4',
  googleBusinessAccountRequest: jest.fn(async () => ({})),
}))

const account = (extra: Partial<SocialAccount> = {}) =>
  ({ id: 'acc1', accountName: 'Acme', accessToken: 'tok', accountId: 'hook1', ...extra }) as SocialAccount

const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})
const ok = (body: unknown = {}, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('live edit requests', () => {
  it('LinkedIn: a PARTIAL_UPDATE of commentary on the post urn', async () => {
    fetchMock.mockResolvedValueOnce(ok(undefined, 204))

    await editOnLinkedIn(account(), 'urn:li:share:9', 'hello')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`https://api.linkedin.com/rest/posts/${encodeURIComponent('urn:li:share:9')}`)
    expect(init.method).toBe('POST')
    expect(init.headers['X-RestLi-Method']).toBe('PARTIAL_UPDATE')
    expect(JSON.parse(init.body)).toEqual({ patch: { $set: { commentary: 'hello' } } })
  })

  it('LinkedIn: a refusal throws with the status', async () => {
    fetchMock.mockResolvedValueOnce(new Response('ACCESS_DENIED', { status: 403 }))

    await expect(editOnLinkedIn(account(), 'urn:li:share:9', 'hello')).rejects.toThrow('LinkedIn edit failed (403)')
  })

  it('Facebook: `message` on a feed post, `description` on a video', async () => {
    fetchMock.mockResolvedValue(ok({ success: true }))

    await editOnFacebook(account(), '123_456', 'feed text')
    await editOnFacebook(account(), '789', 'video text')

    expect(String(fetchMock.mock.calls[0][1].body)).toContain('message=feed+text')
    expect(String(fetchMock.mock.calls[1][1].body)).toContain('description=video+text')
  })

  it('Pinterest: a PATCH of the pin description', async () => {
    fetchMock.mockResolvedValueOnce(ok({ id: 'pin1' }))

    await editOnPinterest(account(), 'pin1', 'new description')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/v5\/pins\/pin1$/)
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body)).toEqual({ description: 'new description' })
  })

  it("Pinterest: an app-access 401 (code 3) throws Pinterest's words, read as an app-access refusal (#3231)", async () => {
    const body = JSON.stringify({ code: 3, message: 'Your application does not have access to this restricted feature.' })
    fetchMock.mockResolvedValueOnce(new Response(body, { status: 401 }))

    const error = await editOnPinterest(account(), 'pin1', 'new description').catch((e: Error) => e)

    expect((error as Error).message).toMatch(/^Pinterest refused Antwork's app access to this account \(401\)/)
    expect(isPinterestAppAccessRefused((error as Error).message)).toBe(true)
  })

  it("Discord: a PATCH of the webhook's own message, mentions inert", async () => {
    fetchMock.mockResolvedValueOnce(ok({ id: 'm1' }))

    await editOnDiscord(account({ accountId: 'hook1', accessToken: 'secret' }), 'm1', 'edited')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://discord.com/api/v10/webhooks/hook1/secret/messages/m1')
    expect(init.method).toBe('PATCH')
    expect(JSON.parse(init.body)).toEqual({ content: 'edited', allowed_mentions: { parse: [] } })
  })

  it('Mastodon: reads the status, then PUTs the text with its media kept', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ media_attachments: [{ id: 'media1' }], sensitive: false, spoiler_text: '', language: 'en' }))
      .mockResolvedValueOnce(ok({ id: 's1' }))

    await editOnMastodon(account({ instanceUrl: 'https://mastodon.social' } as Partial<SocialAccount>), 's1', 'toot')

    const [url, init] = fetchMock.mock.calls[1]
    expect(String(url)).toBe('https://mastodon.social/api/v1/statuses/s1')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toEqual(expect.objectContaining({ status: 'toot', media_ids: ['media1'], language: 'en' }))
  })

  it('Google Business Profile: a PATCH with updateMask=summary', async () => {
    const { googleBusinessAccountRequest } = jest.requireMock('@/lib/platforms/google-business/api')

    await editOnGoogleBusiness(account(), 'accounts/1/locations/2/localPosts/3', 'offer')

    expect(googleBusinessAccountRequest).toHaveBeenCalledWith(
      expect.anything(),
      'https://mybusiness.googleapis.com/v4/accounts/1/locations/2/localPosts/3?updateMask=summary',
      'edit',
      { method: 'PATCH', body: { summary: 'offer' } },
    )
  })
})
