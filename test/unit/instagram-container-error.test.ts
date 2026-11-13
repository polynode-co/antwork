import { readFileSync } from 'fs'
import { join } from 'path'
import { instagramStatusReason } from '@/lib/platforms/instagram/publisher'
import { isPreflightRejection, parsePlatformError, PreflightRejectionError, wasRecognised } from '@/lib/platforms/common/error-parser'

const publisher = readFileSync(join(process.cwd(), 'src/lib/platforms/instagram/publisher.ts'), 'utf8')

/**
 * A carousel's video container can come back `status_code: ERROR`.
 * The throw sat inside the poll's own try, whose catch logged "continuing to
 * poll", so each attempt polled a dead container for 5 minutes, built the
 * carousel anyway, and got a generic `500 is_transient` from Instagram: every
 * Cloud Task attempt retried, and the post said "Instagram's servers are
 * experiencing issues" when its video needed re-exporting.
 */
describe('an Instagram container in ERROR is a permanent refusal', () => {
  const waitFn = publisher.slice(
    publisher.indexOf('const waitForContainerReady'),
    publisher.indexOf('if (isCarousel)'),
  )

  it('leaves the poll loop instead of throwing inside its catch-all try', () => {
    expect(waitFn).toContain("if (containerStatus === 'ERROR') break;")
    const tryBlock = waitFn.slice(waitFn.indexOf('try {'), waitFn.indexOf('} catch (statusError)'))
    expect(tryBlock).not.toMatch(/throw new /)
  })

  it('throws a PreflightRejectionError after the loop, so the route does not retry', () => {
    const afterLoop = waitFn.slice(waitFn.indexOf("if (containerStatus === 'ERROR') {"))
    expect(afterLoop).toContain('throw new PreflightRejectionError(')
  })

  it('which the parser recognises, so no $exception is filed', () => {
    const error = new PreflightRejectionError("Instagram couldn't process this video.")
    expect(isPreflightRejection(error)).toBe(true)
    expect(wasRecognised(parsePlatformError(error, 'instagram'))).toBe(true)
  })
})

describe("Instagram's own reason rides on the refusal", () => {
  it('keeps a status that says something, trimmed', () => {
    expect(instagramStatusReason('Error: Media upload has failed with error code 2207026')).toBe(
      'Error: Media upload has failed with error code 2207026',
    )
    expect(instagramStatusReason('x'.repeat(300))).toHaveLength(200)
  })

  it('drops a bare status code', () => {
    expect(instagramStatusReason('ERROR')).toBeNull()
    expect(instagramStatusReason(undefined)).toBeNull()
    expect(instagramStatusReason('  ')).toBeNull()
  })
})
