/**
 * #3208: on /oauth/consent a Google popup blocked by the browser (Mobile
 * Safari) showed Firebase's raw error and no next step; one person from an AI
 * client's connect link failed several times and never signed in. /login already explained it and offered a
 * retry. The consent page now classifies the failure the same way.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import { classifyAuthFailure, googleFailureNotice } from '@/lib/auth-error'

const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

describe('googleFailureNotice', () => {
  it('turns a blocked popup into the blocked notice', () => {
    const { reason } = classifyAuthFailure(new Error('Firebase: Error (auth/popup-blocked).'))
    expect(googleFailureNotice(reason)).toBe('blocked')
  })

  it.each(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'])(
    'shows nothing when the user aborted (%s)',
    (reason) => {
      expect(googleFailureNotice(reason)).toBe('none')
    },
  )

  it.each(['auth/internal-error', 'auth/network-request-failed', 'auth/web-storage-unsupported', 'unknown'])(
    'points at the email link when the browser or Google failed (%s)',
    (reason) => {
      expect(googleFailureNotice(reason)).toBe('email_fallback')
    },
  )

  it.each(['auth/too-many-requests', 'auth/user-disabled', 'allowlist_rejected'])(
    'shows the error when email would fail the same way (%s)',
    (reason) => {
      expect(googleFailureNotice(reason)).toBe('error')
    },
  )
})

describe('the consent page uses it', () => {
  const page = read('src/app/[locale]/(public)/oauth/consent/consent-screen.tsx')

  it('classifies the failure instead of showing the raw message', () => {
    expect(page).toContain('googleFailureNotice(reason)')
    expect(page).not.toContain("message.includes('popup-closed-by-user')")
  })

  // And for an attempt that never finished (#3356), not for the email fallback,
  // nor once Google keeps stalling on iPhone (#3409).
  it('offers a retry only for a blocked popup or an unfinished attempt', () => {
    expect(page).toMatch(/\(googleNotice === 'blocked' \|\| \(googleNotice === 'unfinished' && !googleStalled\)\) && \(\s*<button/)
    expect(page).toContain("t('googleBlockedRetry')")
  })

  it.each(['en', 'es'])('ships the copy in %s', (locale) => {
    const consent = JSON.parse(read(`src/messages/${locale}.json`)).oauthConsent
    for (const key of ['googleBlockedBody', 'googleBlockedRetry', 'googleFallbackBody']) {
      expect(consent[key]).toEqual(expect.any(String))
    }
  })
})
