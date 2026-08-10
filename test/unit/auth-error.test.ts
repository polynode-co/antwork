/**
 * The sign-in funnel keys its `sign_in_failed` events on `classifyAuthFailure`,
 * and the toast copy depends on the allowlist rejection carrying a code. These
 * tests pin both so the funnel reason and the report tier can't drift.
 */
import {
  ALLOWLIST_REJECTED_CODE,
  AllowlistRejectedError,
  classifyAuthFailure,
  extractAuthErrorCode,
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

  it('escalates network and config failures to Error Tracking', () => {
    expect(classifyAuthFailure({ code: 'auth/network-request-failed' }).report).toBe(true)
    expect(classifyAuthFailure({ code: 'auth/operation-not-allowed' }).report).toBe(true)
  })

  it('escalates an unclassifiable error', () => {
    expect(classifyAuthFailure(new Error('boom'))).toEqual({ reason: 'unknown', report: true })
  })
})
