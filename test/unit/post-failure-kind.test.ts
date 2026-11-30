import { readFileSync } from 'node:fs'
import { failureKind, usefulAdvice } from '@/lib/posts/failure-kind'
import { parsePlatformError, wasRecognised, isFacebookPageUnreachable, FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE } from '@/lib/platforms/common/error-parser'
import { isRepeatedFacebookPageTokenRefusal } from '@/lib/platforms/facebook/page-token-refusal'

const kind = (platform: string, message: string) => failureKind(platform, parsePlatformError(new Error(message), platform))

describe('failureKind', () => {
  it('reads an X 402 as our usage cap, not the user', () => {
    expect(kind('x', 'X API error (402). Please try again or contact support if the issue persists.')).toBe('ours')
  })

  it('a 402 elsewhere is not ours by default', () => {
    expect(kind('linkedin', 'LinkedIn API error (402)')).toBe('retry')
  })

  it('sends an expired token to reconnect', () => {
    expect(kind('linkedin', 'LinkedIn API error (401): token expired')).toBe('reconnect')
  })

  it('a rate limit is a wait, not a retry', () => {
    expect(kind('x', 'X API error (429): rate limit exceeded')).toBe('wait')
  })

  it('a Google daily quota on 403 is a wait, not a reconnect', () => {
    expect(failureKind('youtube', {
      statusCode: 403,
      errorMessage: 'quotaExceeded',
      actionableAdvice: 'Your daily youtube API quota is used up. It resets at midnight Pacific Time.',
    })).toBe('wait')
  })

  it('a rejected payload is something to fix', () => {
    expect(kind('x', 'X API error (400): invalid media')).toBe('fix')
  })

  // prd 2026-11-01..03: one workspace's scheduled Facebook photo posts all
  // failed as "fix" with nobody told the real fix.
  it('a missing Facebook Page permission is a reconnect, not bad content', () => {
    const msg = 'Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook photo upload failed (400): {"error":{"message":"Any of the pages_read_engagement, pages_manage_metadata,\n        pages_read_user_content, pages_manage_ads, pages_show_list or pages_messaging permission(s) must be granted before impersonating a user\'s page.","type":"OAuthException","code":190}}'
    expect(kind('facebook', msg)).toBe('reconnect')
    expect(parsePlatformError(new Error(msg), 'facebook').actionableAdvice).toMatch(/Reconnect Facebook/)
  })

  // #3305: the Page's photo upload answered code 100 and the
  // user was told to check their media, so they retried three times.
  it("a Page the token can no longer reach is a reconnect, not bad media", () => {
    const msg = 'Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook photo upload failed (400): {"error":{"message":"Unsupported request - method type: post","type":"GraphMethodException","code":100,"fbtrace_id":"x"}}'
    const parsed = parsePlatformError(new Error(msg), 'facebook')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toMatch(/Reconnect Facebook .* select this Page/)
    expect(parsed.actionableAdvice).not.toMatch(/media files/)
    expect(kind('facebook', msg)).toBe('reconnect')
    expect(isFacebookPageUnreachable('(#100) Unsupported post request. Object with ID \'123\' does not exist, cannot be loaded due to missing permissions, or does not support this operation.')).toBe(true)
    expect(isFacebookPageUnreachable('Facebook photo upload failed (400): Invalid parameter')).toBe(false)
    // Only Facebook: another platform's wording is left to its own branches.
    expect(parsePlatformError(new Error(msg), 'instagram').actionableAdvice).not.toMatch(/select this Page/)
  })

  // #3652: Facebook refusing the Page token for one upload. The same post
  // published on its next attempt (prd 2026-11-07), so the advice says publish
  // again first; the card's primary action must follow it, not offer Reconnect.
  // The "has been deleted" wording is the one seen then, so it is covered too.
  it('a Page token refused for one upload is a retry, with reconnect only as the fallback', () => {
    const photo = 'Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook photo upload failed (400): {"error":{"message":"This Page access token belongs to a Page that has been deleted"}}'
    const video = 'Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook video upload failed (400): {"error":{"message":"This Page access token belongs to a Page that has been deleted","type":"OAuthException"}}'
    for (const msg of [photo, video]) {
      const parsed = parsePlatformError(new Error(msg), 'facebook')
      expect(failureKind('facebook', parsed)).toBe('retry')
      expect(parsed.actionableAdvice).toMatch(/Publish again; if it happens again, reconnect Facebook/)
    }
    // Facebook only: another platform's wording keeps its own classification.
    expect(kind('linkedin', 'LinkedIn API error (401): This Page access token belongs to a Page')).toBe('reconnect')
  })

  // #3659: a Page that stays refused failed every scheduled Reel the same way,
  // each read as a one-off. The second refusal with nothing published between is a reconnect.
  describe('a Page token refused again', () => {
    const msg = 'Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook video upload failed (400): {"error":{"message":"This Page access token belongs to a Page that is not accessible","type":"OAuthException","code":190}}'
    const connectedAt = new Date('2026-11-01T00:00:00Z')

    it('the first refusal is a retry: the account has no mark yet', () => {
      expect(isRepeatedFacebookPageTokenRefusal({ connectedAt })).toBe(false)
      const parsed = parsePlatformError(new Error(msg), 'facebook')
      expect(failureKind('facebook', parsed)).toBe('retry')
      expect(parsed.actionableAdvice).toMatch(/^Facebook refused this Page's access for this upload\. Publish again/)
    })

    it('a refusal after an earlier one, with no publish or reconnect since, is a reconnect that leads with reconnecting', () => {
      const refusedAt = { toMillis: () => Date.parse('2026-11-30T11:00:00Z') } // a Firestore Timestamp, as loaded
      expect(isRepeatedFacebookPageTokenRefusal({ connectedAt, facebookPageTokenRefusedAt: refusedAt })).toBe(true)
      const parsed = { ...parsePlatformError(new Error(msg), 'facebook'), actionableAdvice: FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE }
      expect(failureKind('facebook', parsed)).toBe('reconnect')
      expect(wasRecognised(parsed)).toBe(true)
      expect(FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE).toMatch(/publishing again will not help\. Reconnect Facebook .* select this Page/)
    })

    it('a mark older than the last reconnect does not count', () => {
      expect(isRepeatedFacebookPageTokenRefusal({
        connectedAt: new Date('2026-11-30T12:00:00Z'),
        facebookPageTokenRefusedAt: new Date('2026-11-30T11:00:00Z'),
      })).toBe(false)
    })

    it('the publish route marks each refusal, flags a repeat for reconnection and clears the mark on success', () => {
      const route = readFileSync('src/app/api/posts/publish/[platform]/route.ts', 'utf8')
      expect(route).toMatch(/isFacebookPageTokenRepeat = isFacebookPageTokenRefusal && isRepeatedFacebookPageTokenRefusal\(account\)/)
      expect(route).toMatch(/if \(isFacebookPageTokenRepeat\) parsed\.actionableAdvice = FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE/)
      expect(route).toMatch(/const isFacebookPermission = [^;]*isFacebookPageTokenRepeat/)
      expect(route).toMatch(/if \(isFacebookPageTokenRefusal\) \{[\s\S]{0,200}facebookPageTokenRefusedAt: Timestamp\.now\(\)/)
      expect(route).toMatch(/facebookPageTokenRefusedAt: FieldValue\.delete\(\)/)
    })
  })

  it('the publish route treats it as a reconnect that is not retried', () => {
    const route = readFileSync('src/app/api/posts/publish/[platform]/route.ts', 'utf8')
    expect(route).toMatch(/const reconnectRequired = [^;]*isFacebookPermission/)
    expect(route).toMatch(/isPermanent =[^;]*isFacebookPermission/)
  })

  it('a server error is worth retrying', () => {
    expect(kind('x', 'X API error (503)')).toBe('retry')
  })
})

describe('usefulAdvice', () => {
  it('drops the parser fallback that only says to contact support', () => {
    expect(usefulAdvice({ actionableAdvice: 'Please contact support if this issue persists.' })).toBeNull()
  })

  it('keeps advice that says what to do', () => {
    expect(usefulAdvice({ actionableAdvice: 'Reconnect your X account.' })).toBe('Reconnect your X account.')
  })
})
