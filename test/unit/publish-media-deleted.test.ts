import { readFileSync } from 'fs'
import { join } from 'path'
import { isPreflightRejection, MEDIA_DELETED_MESSAGE, MEDIA_NOT_IN_LIBRARY_MESSAGE, parsePlatformError, PreflightRejectionError, wasRecognised } from '@/lib/platforms/common/error-parser'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

/**
 * 2026-10-19: a scheduled Instagram reel whose video had been deleted from the
 * library threw a plain Error, so Cloud Tasks retried it five times as a
 * transient 500. A deleted file cannot come back; every publisher refuses.
 */
describe('media deleted from the library is a refusal, not a transient failure', () => {
  it.each(['facebook', 'instagram', 'linkedin', 'pinterest', 'threads', 'tiktok', 'x', 'youtube'])(
    '%s refuses with MEDIA_DELETED_MESSAGE',
    (platform) => {
      const src = read(`src/lib/platforms/${platform}/publisher.ts`)
      expect(src).toContain('new PreflightRejectionError(MEDIA_DELETED_MESSAGE)')
    },
  )

  it('instagram does not wrap the refusal into a plain Error', () => {
    const src = read('src/lib/platforms/instagram/publisher.ts')
    const rethrow = src.indexOf('if (isPreflightRejection(error)) throw error;')
    const wrap = src.indexOf('throw new Error(`Failed to process media for Instagram')
    expect(rethrow).toBeGreaterThan(-1)
    expect(rethrow).toBeLessThan(wrap)
  })

  it('which the parser recognises, so no $exception is filed', () => {
    const error = new PreflightRejectionError(MEDIA_DELETED_MESSAGE)
    expect(isPreflightRejection(error)).toBe(true)
    expect(wasRecognised(parsePlatformError(error, 'instagram'))).toBe(true)
  })
})

/**
 * 2026-10-16: a CloudFront JPEG attached over MCP reached the Instagram
 * publisher, which threw a plain "Expected Firebase Storage URL" Error: retried
 * as transient and filed `publish:instagram:unclassified`.
 */
describe('media Antwork does not store is a refusal, not a transient failure', () => {
  it('instagram refuses with MEDIA_NOT_IN_LIBRARY_MESSAGE', () => {
    const src = read('src/lib/platforms/instagram/publisher.ts')
    expect(src).toContain('new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE)')
    expect(src).not.toContain('Expected Firebase Storage URL')
  })

  it('which the parser recognises, so no $exception is filed', () => {
    const error = new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE)
    expect(wasRecognised(parsePlatformError(error, 'instagram'))).toBe(true)
  })
})
