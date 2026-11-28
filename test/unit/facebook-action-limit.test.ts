import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFacebookActionLimit, parsePlatformError, wasRecognised } from '@/lib/platforms'
import { failureKind } from '@/lib/posts/failure-kind'

/**
 * Facebook limiting how often an account can post answered "There's an issue
 * with your media files" (prd 2026-11-19 and 11-28, #3557): a 400 at the video
 * upload's start, whose wrapper says "media" and "video", so the 400 branch
 * blamed a file that was fine.
 */
const META_BODY =
  '{"error":{"message":"We limit how often you can post, comment or do other things in a given amount of time in order to help protect the community from spam. You can try again later.","type":"OAuthException","code":368,"error_subcode":1390008,"is_transient":false}}'
const VIDEO_START =
  `Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook video upload failed (400): start: ${META_BODY}`

const PUBLISH = readFileSync(join(process.cwd(), 'src/app/api/posts/publish/[platform]/route.ts'), 'utf8')

describe("Facebook's posting rate limit", () => {
  it('gets the rate-limit advice, not the media advice', () => {
    const parsed = parsePlatformError(new Error(VIDEO_START), 'facebook')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.statusCode).toBe(400)
    expect(parsed.actionableAdvice).toContain('limiting how often this account can post')
    expect(parsed.actionableAdvice).not.toContain('media files')
    expect(parsed.actionableAdvice).toContain('reconnecting will not help')
  })

  it('reads as wait, not fix, from what the post stores', () => {
    const parsed = parsePlatformError(new Error(VIDEO_START), 'facebook')
    expect(failureKind('facebook', parsed)).toBe('wait')
  })

  it('is recognised on every Facebook upload path, and by wording or subcode alone', () => {
    for (const message of [
      `Facebook photo upload failed (400): ${META_BODY}`,
      `Facebook reel upload start failed (400): ${META_BODY}`,
      `Facebook story publish failed (400): ${META_BODY}`,
      `Facebook API error (400): ${META_BODY}`,
      'Facebook API error (400): {"error":{"message":"We limit how often you can post…"}}',
      'Facebook API error (400): {"error":{"code":368,"error_subcode":1390008}}',
    ]) {
      expect(isFacebookActionLimit(message)).toBe(true)
      expect(failureKind('facebook', parsePlatformError(new Error(message), 'facebook'))).toBe('wait')
    }
  })

  it('is not a reconnect even as a 403', () => {
    const parsed = parsePlatformError(new Error(`Facebook API auth error (403): token may be expired or missing permissions. ${META_BODY}`), 'facebook')
    expect(failureKind('facebook', parsed)).toBe('wait')
    expect(PUBLISH).toMatch(/const isAuthError =[\s\S]{0,120}!isFacebookLimited && !isValidation/)
  })

  it('is final for the post: no fast automatic retry', () => {
    expect(PUBLISH).toMatch(/isLinkedInShareCap \|\| isFacebookLimited;/)
  })

  it('leaves the identity check (also code 368) and real media errors alone', () => {
    const identity = 'Facebook API error (400): {"error":{"message":"Confirm your identity before you can publish as this Page.","code":368}}'
    expect(isFacebookActionLimit(identity)).toBe(false)
    const media = parsePlatformError(new Error('Facebook video upload failed (400): start: {"error":{"message":"Invalid video file"}}'), 'facebook')
    expect(media.actionableAdvice).toContain('media files')
  })
})
