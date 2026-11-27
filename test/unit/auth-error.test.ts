/**
 * The sign-in funnel keys its `sign_in_failed` events on `classifyAuthFailure`,
 * and the toast copy depends on the allowlist rejection carrying a code. These
 * tests pin both so the funnel reason and the report tier can't drift.
 */
import {
  ALLOWLIST_REJECTED_CODE,
  AllowlistRejectedError,
  classifyAuthFailure,
  EMAIL_REQUIRED_CODE,
  extractAuthErrorCode,
  GOOGLE_SCRIPT_BLOCKED_REASON,
  spentLinkOutcome,
  suggestsEmailFallback,
} from '@/lib/auth-error'

describe('AllowlistRejectedError', () => {
  it('carries the allowlist code', () => {
    expect(new AllowlistRejectedError().code).toBe(ALLOWLIST_REJECTED_CODE)
  })
})

describe('extractAuthErrorCode', () => {
  it('reads a Firebase code from .code', () => {
    expect(extractAuthErrorCode({ code: 'auth/too-many-requests' })).toBe('auth/too-many-requests')
  })

  it('parses a code from the message when .code is absent', () => {
    expect(extractAuthErrorCode(new Error('Something (auth/invalid-email).'))).toBe('auth/invalid-email')
  })

  it('returns null for an uncoded error', () => {
    expect(extractAuthErrorCode(new Error('boom'))).toBeNull()
  })
})

describe('classifyAuthFailure', () => {
  it('maps the allowlist rejection to a product reason, not Error Tracking', () => {
    expect(classifyAuthFailure(new AllowlistRejectedError())).toEqual({
      reason: 'allowlist_rejected',
      report: false,
    })
  })

  it('keeps expected Firebase codes as product events only', () => {
    expect(classifyAuthFailure({ code: 'auth/popup-blocked' })).toEqual({
      reason: 'auth/popup-blocked',
      report: false,
    })
  })

  it('escalates config failures to Error Tracking', () => {
    // `operation-not-allowed` means a provider is switched off in the Firebase
    // console while its button is still on the page — the defect that shipped a
    // dead GitHub sign-in for months.
    expect(classifyAuthFailure({ code: 'auth/operation-not-allowed' }).report).toBe(true)
    expect(classifyAuthFailure({ code: 'auth/internal-error' }).report).toBe(true)
  })

  it('does NOT escalate a network failure — that is the user\'s connection', () => {
    // Firebase raises this when the device is offline or the request to Google
    // was interrupted: a phone on flaky mobile data, or an ad blocker. There is
    // no line of our code anyone would change. It still reaches
    // `authAnalytics.failed` as a product event, so the volume stays countable.
    expect(classifyAuthFailure({ code: 'auth/network-request-failed' })).toEqual({
      reason: 'auth/network-request-failed',
      report: false,
    })
  })

  it('counts a blocked Google sign-in script without reporting it', () => {
    // Firebase's `loadJS` rejects a failed <script> with `internal-error` and
    // the script's error Event as `customData` (#3307).
    const event = new Event('error')
    const failure = classifyAuthFailure({ code: 'auth/internal-error', customData: event })
    expect(failure).toEqual({ reason: GOOGLE_SCRIPT_BLOCKED_REASON, report: false })
    expect(suggestsEmailFallback(failure.reason)).toBe(true)
    // Duck-typed shape, as without a DOM Event.
    expect(
      classifyAuthFailure({ code: 'auth/internal-error', customData: { type: 'error', target: {} } }).report
    ).toBe(false)
    // Any other internal-error still files.
    expect(classifyAuthFailure({ code: 'auth/internal-error', customData: { appName: '[DEFAULT]' } }).report).toBe(true)
  })

  it('escalates an unclassifiable error', () => {
    expect(classifyAuthFailure(new Error('boom'))).toEqual({ reason: 'unknown', report: true })
  })

  it('never reports a magic link opened without the stored email', () => {
    // The finish page asks for the address instead. On 2026-10-12 one slipped
    // past the page's message check and was filed as an $exception; the code
    // is what both the page and this classifier key on now.
    const err = Object.assign(new Error('EMAIL_REQUIRED'), { code: EMAIL_REQUIRED_CODE })
    expect(extractAuthErrorCode(err)).toBe(EMAIL_REQUIRED_CODE)
    expect(classifyAuthFailure(err)).toEqual({ reason: 'email_required', report: false })
  })
})


describe('suggestsEmailFallback', () => {
  it('points at the email link when the browser or Google failed', () => {
    for (const reason of ['auth/internal-error', 'auth/popup-blocked', 'auth/network-request-failed', 'auth/web-storage-unsupported', 'unknown']) {
      expect(suggestsEmailFallback(reason)).toBe(true)
    }
  })

  it('stays out of the way when the user stopped, or email would fail too', () => {
    for (const reason of ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled', 'auth/user-disabled', 'auth/too-many-requests', 'allowlist_rejected']) {
      expect(suggestsEmailFallback(reason)).toBe(false)
    }
  })
})

describe('spentLinkOutcome', () => {
  // A dead-link failure is often someone already signed in who opened the same email again.
  it.each(['auth/invalid-action-code', 'auth/expired-action-code', 'invalid_link'])(
    'sends a signed-in user on past a spent link (%s)',
    (reason) => {
      expect(spentLinkOutcome(reason, true)).toBe('continue')
    },
  )

  it('offers a new link when nobody is signed in', () => {
    expect(spentLinkOutcome('auth/invalid-action-code', false)).toBe('offer_new_link')
  })

  it('still shows other failures to a signed-in user', () => {
    expect(spentLinkOutcome('auth/network-request-failed', true)).toBe('offer_new_link')
  })

  // A fresh link would be refused the same way, so no resend loop (#3269).
  it.each([true, false])('says an allowlist rejection is not allowed here (signed in: %s)', (signedIn) => {
    expect(spentLinkOutcome('allowlist_rejected', signedIn)).toBe('not_allowed')
  })

  // Firebase checks the address before it consumes the code, so the link still
  // works with the right one: ask again, never "expired or already used" (#3532).
  it.each([true, false])('asks for the address again when it does not match the link (signed in: %s)', (signedIn) => {
    expect(spentLinkOutcome('auth/invalid-email', signedIn)).toBe('email_mismatch')
  })
})
