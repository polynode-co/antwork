import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

/**
 * Guards that EVERY social platform emits its connection event.
 *
 * This is a coverage test over source text rather than behaviour, and that is
 * deliberate: the bug it exists to prevent was not a wrong value, it was an
 * absence. On 2026-08-02, `social_account_connected` had never fired once in
 * production — six of eight callbacks emitted nothing at all, and the two that
 * did only covered one of their branches. Nothing errored, no test failed, and
 * the funnel simply had no data in it for months.
 *
 * A unit test of the emitter cannot catch that. Only "did we wire it up
 * everywhere" can, and the failure mode returns the moment someone adds a
 * ninth platform.
 */

const CALLBACK_DIR = join(process.cwd(), 'src/app/api/socials')

const PLATFORMS = [
  'x',
  'threads',
  'tiktok',
  'instagram',
  'pinterest',
  'facebook',
  'linkedin',
  'youtube',
] as const

/** Platforms whose accounts are chosen in a picker after the OAuth callback. */
const MULTI_ACCOUNT_PLATFORMS = ['linkedin', 'youtube', 'facebook'] as const

function callbackSource(platform: string): string {
  return readFileSync(join(CALLBACK_DIR, platform, 'callback/route.ts'), 'utf8')
}

describe('social connect instrumentation coverage', () => {
  it.each(PLATFORMS)('%s callback emits social_account_connected', (platform) => {
    expect(callbackSource(platform)).toContain('captureSocialConnected({')
  })

  it.each(MULTI_ACCOUNT_PLATFORMS)('%s select endpoint emits it too', (platform) => {
    const path = join(CALLBACK_DIR, platform, 'select/route.ts')
    expect(existsSync(path)).toBe(true)
    expect(readFileSync(path, 'utf8')).toContain('captureSocialConnected({')
  })

  it('covers every platform that has a callback — no platform added without an emitter', () => {
    // Catches the ninth platform someone adds next year.
    const onDisk = require('fs')
      .readdirSync(CALLBACK_DIR, { withFileTypes: true })
      .filter((d: { isDirectory: () => boolean; name: string }) => d.isDirectory())
      .map((d: { name: string }) => d.name)
      .filter((name: string) => existsSync(join(CALLBACK_DIR, name, 'callback/route.ts')))

    expect(onDisk.sort()).toEqual([...PLATFORMS].sort())
  })

  it('no longer emits from the browser', () => {
    // The browser emitter fired from whichever page the callback happened to
    // redirect to, and the callbacks redirect to three different places. The
    // /home one was unreachable outright.
    const home = readFileSync(
      join(process.cwd(), 'src/app/[locale]/(app)/home/page.tsx'),
      'utf8'
    )
    const select = readFileSync(
      join(
        process.cwd(),
        'src/app/[locale]/(app)/workspace/[workspaceId]/socials/[platform]/select/page.tsx'
      ),
      'utf8'
    )
    expect(home).not.toContain('socialAccountConnected')
    expect(select).not.toContain('socialAccountConnected')
  })

  it('emits after the account write, not before', () => {
    // threads originally got this wrong: the emit landed above
    // `saveThreadsAccount`, so a failed save would still have counted as a
    // connection.
    const threads = callbackSource('threads')
    expect(threads.indexOf('saveThreadsAccount(')).toBeLessThan(
      threads.indexOf('captureSocialConnected({')
    )
  })
})

/**
 * Every callback must also report the failures it swallows.
 *
 * The same absence-shaped bug as above, one layer down: these handlers catch,
 * log and redirect, so they never throw and `onRequestError` never sees them.
 * All eight were invisible to Error Tracking until 2026-08-10, and the only
 * signal was `social_connect_failed` — which counts the outcome but carries no
 * stack and cannot say what broke.
 */
describe('social callback error-reporting coverage', () => {
  it.each(PLATFORMS)('%s callback reports unhandled failures', (platform) => {
    expect(callbackSource(platform)).toContain('reportSocialCallbackError(')
  })
})
