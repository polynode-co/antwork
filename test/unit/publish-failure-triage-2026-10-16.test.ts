import { readFileSync } from 'fs'
import { join } from 'path'
import { isPreflightRejection, parsePlatformError, PreflightRejectionError, wasRecognised } from '@/lib/platforms/common/error-parser'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

/**
 * Two prd defects from 2026-10-16.
 *
 * 1. An Instagram post with nothing attached threw a plain Error, so the
 *    publish route treated it as transient: five attempts, and a
 *    `publish:instagram:unclassified` $exception on each. Nothing attached is
 *    deterministic; it is a pre-flight refusal.
 * 2. Three taps on the mobile schedule sheet scheduled one reel three times,
 *    and all three published. Compose now sends one request at a time.
 */
describe('missing media is a refusal, not a transient failure', () => {
  it.each([
    ['src/lib/platforms/instagram/publisher.ts', "PreflightRejectionError('Instagram requires at least one image or video. Please add media to your post.')"],
    ['src/lib/platforms/pinterest/publisher.ts', "PreflightRejectionError('Pinterest requires an image or video. Please add media to your post.')"],
  ])('%s throws a PreflightRejectionError when nothing is attached', (file, expected) => {
    expect(read(file)).toContain(expected)
  })

  it('which the parser recognises, so no $exception is filed', () => {
    const error = new PreflightRejectionError('Instagram requires at least one image or video. Please add media to your post.')
    expect(isPreflightRejection(error)).toBe(true)
    expect(wasRecognised(parsePlatformError(error, 'instagram'))).toBe(true)
  })
})

describe('compose sends once', () => {
  it('routes both send buttons through the in-flight guard', () => {
    const page = read('src/app/[locale]/(app)/workspace/[workspaceId]/compose/page.tsx')
    expect(page).toContain('onSchedule={guardedSchedule}')
    expect(page).toContain('onPostNow={guardedPostNow}')
    expect(page).toMatch(/if \(sendInFlightRef\.current\) return/)
  })

  it('disables the mobile schedule sheet button while it submits', () => {
    expect(read('src/components/workspace/compose/mobile-compose.tsx')).toContain('disabled={!chosenLabel || past || submitting || Boolean(blockedReason)}')
  })
})
