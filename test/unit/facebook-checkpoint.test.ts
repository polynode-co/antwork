/**
 * Meta's login checkpoint on the Facebook account behind a Page (#3619, prd
 * 2026-11-29: one scheduled photo post). It arrived on the photo upload, so the
 * publisher wrapped it as a refusal of the file, and the post read as a bad
 * image (`failure_kind: fix`, "replace or remove it") with nothing on the
 * account. The owner clears it on facebook.com; a reconnect does nothing.
 */
const writes: Array<[string, Record<string, unknown>]> = []
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: (id: string) => ({ update: async (d: Record<string, unknown>) => void writes.push([id, d]) }) }),
  }),
}))

import { parsePlatformError, wasRecognised } from '@/lib/platforms'
import { isFacebookCheckpoint, isInstagramCheckpoint, metaExpiredSessionPlatform } from '@/lib/platforms/common/error-parser'
import { failureKind } from '@/lib/posts/failure-kind'
import { platformHold, platformHoldAdvice, platformHoldKindFor, PLATFORM_HOLD_FIELDS } from '@/lib/socials/platform-hold'
import { selectAttention } from '@/lib/socials/account-attention'
import { checkAccountHealth } from '@/lib/services/connection-health-service'
import type { SocialAccount } from '@/types/database'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

const BODY =
  '{"error":{"message":"You cannot access the app till you log in to www.facebook.com and follow the instructions given.","type":"OAuthException","code":190,"error_subcode":459,"fbtrace_id":"A1"}}'
/** What the photo upload throws (`mediaFileAnswerError`). */
const WRAPPED = `Facebook refused the file "photo.png" (400): ${BODY}`
/** The same answer with the prefix Instagram's checkpoint carries. */
const PREFIXED = `Facebook refused the file "photo.png" (400): {"error":{"message":"Error validating access token: You cannot access the app till you log in to www.facebook.com and follow the instructions given.","type":"OAuthException","code":190}}`

describe('isFacebookCheckpoint', () => {
  it('matches the Facebook wording only', () => {
    expect(isFacebookCheckpoint(WRAPPED)).toBe(true)
    expect(isFacebookCheckpoint(PREFIXED)).toBe(true)
    expect(isFacebookCheckpoint('Error validating access token: Session has expired on Thursday')).toBe(false)
    expect(isInstagramCheckpoint(WRAPPED)).toBe(false)
  })

  it('is not an expired session, though it can open with the same words', () => {
    expect(metaExpiredSessionPlatform('facebook', PREFIXED)).toBeNull()
  })
})

describe('parsePlatformError on a Facebook checkpoint', () => {
  it.each([['wrapped as a file refusal', WRAPPED], ['with the access-token prefix', PREFIXED]])(
    '%s: says to clear it on facebook.com, never to fix the file or reconnect',
    (_, message) => {
      const parsed = parsePlatformError(new Error(message), 'facebook')
      expect(wasRecognised(parsed)).toBe(true)
      expect(parsed.actionableAdvice).toContain('facebook.com')
      expect(parsed.actionableAdvice).toContain('publish again')
      expect(parsed.actionableAdvice).toContain('reconnecting will not help')
      expect(parsed.actionableAdvice).not.toContain('photo.png')
      expect(parsed.actionableAdvice).not.toMatch(/replace|remove it|edit/i)
      expect(failureKind('facebook', parsed)).toBe('retry')
    },
  )

  it('still matches once the stored message is cut where the issue quotes it', () => {
    const cut = `${WRAPPED.slice(0, WRAPPED.indexOf('and follow'))}and foll`
    expect(parsePlatformError(new Error(cut), 'facebook').actionableAdvice).toContain('facebook.com')
  })

  it('leaves a real file refusal naming the file', () => {
    const parsed = parsePlatformError(new Error('Facebook refused the file "photo.png" (400): {"error":{"message":"Invalid image"}}'), 'facebook')
    expect(parsed.actionableAdvice).toContain('photo.png')
  })
})

describe('the account shows the hold', () => {
  const NOW = Date.parse('2026-11-29T12:30:00Z')

  it('a Facebook publish meeting it marks the shared checkpoint field', () => {
    expect(platformHoldKindFor('facebook', WRAPPED)).toBe('facebook_checkpoint')
    expect(platformHoldKindFor('facebook', 'Facebook refused the file "photo.png" (400): bad image')).toBeNull()
    expect(platformHoldKindFor('instagram', WRAPPED)).toBeNull()
    expect(PLATFORM_HOLD_FIELDS.facebook_checkpoint).toBe('instagramCheckpointAt')
  })

  it('reads the mark on a Facebook account as a Facebook checkpoint, with Facebook advice', () => {
    const hold = platformHold({ platform: 'facebook', instagramCheckpointAt: new Date(NOW - 60_000) }, NOW)
    expect(hold).toMatchObject({ kind: 'facebook_checkpoint' })
    expect(platformHoldAdvice(hold!)).toContain('facebook.com')
    expect(platformHoldAdvice(hold!)).toContain('reconnecting will not help')
  })

  it('shows on Connections as a Facebook checkpoint, with copy in both locales', () => {
    const held = { id: 'a1', platform: 'facebook', tokenHealthStatus: 'healthy', instagramCheckpointAt: new Date(NOW - 60_000) } as unknown as SocialAccount
    expect(selectAttention([held], NOW)).toMatchObject({ kind: 'facebookCheckpoint' })
    for (const m of [en, es]) {
      const a = m.socials.table as unknown as { openFacebook: string; fix: Record<string, string>; state: Record<string, string> }
      expect(a.openFacebook).toBeTruthy()
      expect(a.fix.facebookCheckpoint).toBeTruthy()
      expect(a.state.facebookCheckpoint).toBeTruthy()
    }
  })
})

describe('the health check on a Facebook Page at a checkpoint', () => {
  const account = {
    id: 'fb1',
    platform: 'facebook',
    accountId: 'P1',
    accountName: 'Page',
    accessToken: 'page-token',
    expiresAt: new Date(Date.now() + 300 * 24 * 3600 * 1000),
  } as unknown as SocialAccount
  const fetchMock = jest.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  it('is left healthy, since a reconnect would not help', async () => {
    fetchMock.mockResolvedValue(new Response(BODY, { status: 400 }))
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: true, tokenHealthStatus: 'healthy' })
  })

  it('still fails a token Facebook says is dead', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":{"message":"Error validating access token: Session has expired","code":190}}', { status: 400 }))
    expect(await checkAccountHealth(account)).toMatchObject({ isHealthy: false })
  })
})
