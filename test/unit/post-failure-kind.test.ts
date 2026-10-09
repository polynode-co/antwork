import { failureKind, usefulAdvice } from '@/lib/posts/failure-kind'
import { parsePlatformError } from '@/lib/platforms/common/error-parser'

const kind = (platform: string, message: string) => failureKind(platform, parsePlatformError(new Error(message), platform))

describe('failureKind', () => {
  it('reads an X 402 as our usage cap, not the user', () => {
    expect(kind('x', 'X API error (402). Please try again or contact support if the issue persists.')).toBe('ours')
  })

  it('a 402 elsewhere is not ours by default', () => {
    expect(kind('linkedin', 'LinkedIn API error (402)')).toBe('retry')
  })

  it('sends an expired token to reconnect', () => {
    expect(kind('linkedin', 'LinkedIn API error (401): token expired')).toBe('reconnect')
  })

  it('a rate limit is a wait, not a retry', () => {
    expect(kind('x', 'X API error (429): rate limit exceeded')).toBe('wait')
  })

  it('a Google daily quota on 403 is a wait, not a reconnect', () => {
    expect(failureKind('youtube', {
      statusCode: 403,
      errorMessage: 'quotaExceeded',
      actionableAdvice: 'Your daily youtube API quota is used up. It resets at midnight Pacific Time.',
    })).toBe('wait')
  })

  it('a rejected payload is something to fix', () => {
    expect(kind('x', 'X API error (400): invalid media')).toBe('fix')
  })

  it('a server error is worth retrying', () => {
    expect(kind('x', 'X API error (503)')).toBe('retry')
  })
})

describe('usefulAdvice', () => {
  it('drops the parser fallback that only says to contact support', () => {
    expect(usefulAdvice({ actionableAdvice: 'Please contact support if this issue persists.' })).toBeNull()
  })

  it('keeps advice that says what to do', () => {
    expect(usefulAdvice({ actionableAdvice: 'Reconnect your X account.' })).toBe('Reconnect your X account.')
  })
})
