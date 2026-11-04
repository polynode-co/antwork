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
  'bluesky',
  'discord',
  'mastodon',
  'telegram',
  // The callback's directory is the registered redirect URI's segment; the
  // platform key, and its other routes, are `google_business`.
  'google-business',
  'slack',
] as const

/** Platforms whose accounts are chosen in a picker after the OAuth callback. */
const MULTI_ACCOUNT_PLATFORMS = ['linkedin', 'youtube', 'facebook', 'google_business', 'slack'] as const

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
      join(process.cwd(), 'src/components/connections/account-picker-modal.tsx'),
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

/**
 * The account picker must not put a parser error in front of the user.
 *
 * `handleSave` did `const errorData = await response.json()` inside its
 * `!response.ok` branch. A non-OK response is not guaranteed to be JSON: when
 * the select route answered with an HTML error page, `.json()` threw a
 * SyntaxError, the catch below toasted `error.message`, and the user was shown
 *
 *     Unexpected token '<', "<!DOCTYPE "... is not valid JSON
 *
 * instead of a reason. `apiResponseError` exists for exactly this — it swallows
 * an unparseable body and keeps the fallback message — and was already imported
 * in this file without being used.
 *
 * Source-text again, for the same reason as the rest of this file: the failure
 * is a shape that reappears the moment someone writes the obvious two lines.
 */
describe('social account picker error handling', () => {
  const selectPage = readFileSync(
    join(process.cwd(), 'src/components/connections/account-picker-modal.tsx'),
    'utf8'
  )

  it('builds the error from the response through apiResponseError', () => {
    expect(selectPage).toContain('await apiResponseError(response,')
  })

  it('never parses a non-OK body directly', () => {
    // The `!response.ok` branch and everything up to its closing brace.
    const branch = selectPage
      .slice(
        selectPage.indexOf('if (!response.ok) {'),
        selectPage.indexOf('onConnected(platform)')
      )
      // Asserts the CALL, not the mention — the comment there names the very
      // thing it is warning against.
      .replace(/\/\/.*$/gm, '')
    expect(branch).not.toContain('response.json()')
  })

  it('only shows a message our own API returned', () => {
    // A network failure or a bug in this file carries a `message` written for
    // us, not for the user, so only ApiResponseError is fit to surface.
    expect(selectPage).toContain('error instanceof ApiResponseError ? error.message')
  })
})
