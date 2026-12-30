import { isFacebookActionLimit, isFacebookIdentityCheck, metaExpiredSessionPlatform, parsePlatformError, wasRecognised } from '@/lib/platforms'
import { FACEBOOK_CHECKPOINT_ADVICE, FACEBOOK_IDENTITY_CHECK_ADVICE, isFacebookCheckpoint } from '@/lib/platforms/common/error-parser'
import { mediaFileAnswerError } from '@/lib/platforms/common/media-file-failure'
import { failureKind } from '@/lib/posts/failure-kind'
import { platformHoldKindFor } from '@/lib/socials/platform-hold'

/**
 * Facebook holding a Page until its admin confirms their identity was answered
 * with "Your post content doesn't meet facebook's requirements" (prd
 * 2026-11-10, reported through report_issue), which sent the user to edit copy.
 * Facebook words it in the account's language, so only the subcode is the same
 * every time.
 */
const IDENTITY =
  'Facebook API error (400): {"error":{"message":"Confirm your identity before you can publish as this Page. Open the Facebook app on your phone and follow the instructions.","type":"OAuthException","code":368}}'

/** A Graph error body as Facebook sends it: non-ASCII escaped, and the subcode after a long `error_data`. */
function graphBody(message: string, code: number, subcode: number): string {
  const escaped = JSON.stringify(message).replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
  return `{"error":{"message":${escaped},"type":"OAuthException","code":${code},"error_data":{"sentry_block_data":"${'A'.repeat(450)}","help_center_id":0,"is_silent":false},"error_subcode":${subcode},"error_user_msg":"","fbtrace_id":"T1"}}`
}

const RUSSIAN = graphBody(
  'Подтвердите личность, прежде чем размещать публикации от имени этой Страницы. Откройте приложение Facebook на телефоне и следуйте инструкциям.',
  368,
  4854002,
)

describe("Facebook's identity confirmation", () => {
  it('is told apart from other Facebook errors', () => {
    expect(isFacebookIdentityCheck(IDENTITY)).toBe(true)
    expect(isFacebookIdentityCheck('Facebook API error (400): {"error":{"message":"Invalid parameter"}}')).toBe(false)
  })

  it('is not the posting limit, which shares code 368', () => {
    const limited = `Facebook API error (400): ${graphBody('Мы ограничиваем частоту публикаций.', 368, 1390008)}`
    expect(isFacebookIdentityCheck(limited)).toBe(false)
    expect(isFacebookActionLimit(limited)).toBe(true)
    expect(isFacebookActionLimit(`Facebook API error (400): ${RUSSIAN}`)).toBe(false)
  })

  it.each([
    ['in English', IDENTITY],
    ['in Russian, on a feed post', `Facebook API error (400): ${RUSSIAN}`],
    ['in Russian, on a Reel', `Facebook reel publish failed (400): ${RUSSIAN}`],
    ['in Russian, on a story', `Facebook story publish failed (400): ${RUSSIAN}`],
    ['in Russian, on a video', `Facebook video upload failed (400): start: ${RUSSIAN}`],
    ['in Russian, on a photo upload', mediaFileAnswerError('Facebook', 'the file "photo.png"', 400, RUSSIAN).message],
  ])('%s: says to confirm the identity in the Facebook app, not to edit the post or reconnect', (_, message) => {
    const parsed = parsePlatformError(new Error(message), 'facebook')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toBe(FACEBOOK_IDENTITY_CHECK_ADVICE)
    expect(parsed.actionableAdvice).toContain('confirm their identity')
    expect(parsed.actionableAdvice).toContain('Facebook app')
    expect(parsed.actionableAdvice.toLowerCase()).not.toContain('reconnect facebook')
    // From what the post stores, where the message is cut before the subcode.
    expect(failureKind('facebook', parsed)).toBe('retry')
    // The account says so too, until a publish succeeds.
    expect(platformHoldKindFor('facebook', message)).toBe('facebook_checkpoint')
  })
})

describe('the other Facebook account refusals, not in English', () => {
  it('reads the login checkpoint from its subcode', () => {
    const message = mediaFileAnswerError('Facebook', 'the file "photo.png"', 400, graphBody('Войдите на сайт.', 190, 459)).message
    const parsed = parsePlatformError(new Error(message), 'facebook')
    expect(parsed.actionableAdvice).toBe(FACEBOOK_CHECKPOINT_ADVICE)
    expect(failureKind('facebook', parsed)).toBe('retry')
    expect(platformHoldKindFor('facebook', message)).toBe('facebook_checkpoint')
    expect(metaExpiredSessionPlatform('facebook', message)).toBeNull()
  })

  it.each([460, 463, 467, 492])('reads a revoked token from subcode %i, as a reconnect', (subcode) => {
    const message = `Facebook API error (400): ${graphBody('Сеанс завершен.', 190, subcode)}`
    expect(metaExpiredSessionPlatform('facebook', message)).toBe('Facebook')
    expect(failureKind('facebook', parsePlatformError(new Error(message), 'facebook'))).toBe('reconnect')
  })

  it('reads neither from the same number under another code', () => {
    expect(isFacebookCheckpoint(graphBody('Ошибка.', 100, 459))).toBe(false)
    expect(metaExpiredSessionPlatform('facebook', graphBody('Ошибка.', 100, 463))).toBeNull()
  })
})

describe("a refused file's error", () => {
  it('keeps a body that is not a Graph error, or carries no error_data, as it is', () => {
    for (const body of ['<html>Bad Request</html>', 'null', '{"error":"invalid_file"}', '{"error": {"message": "Invalid image"}}']) {
      expect(mediaFileAnswerError('Facebook', 'the file', 400, body).message).toBe(`Facebook refused the file (400): ${body}`)
    }
  })
})
