import {
  isTransientFirestoreError,
  readWithRecovery,
  readWithRetry,
  transientFailureCode,
} from '@/lib/profile-read'
import { resolveRedirect } from '@/lib/auth-redirect'
import { firebaseFingerprint } from '@/lib/error-reporting'

/**
 * Regression for 2026-09-25: a brand-new Google signup was bounced to /login
 * twice because Firestore had not connected yet. The account was healthy; the
 * auth handler cleared the user on a transient "client is offline" read.
 */

const firebaseError = (code: string, message = 'boom') =>
  Object.assign(new Error(message), { name: 'FirebaseError', code })

const OFFLINE = firebaseError(
  'unavailable',
  'Failed to get document because the client is offline.',
)

const noSleep = { sleep: () => Promise.resolve() }

describe('isTransientFirestoreError', () => {
  it('recognises the offline read and the transient codes', () => {
    expect(isTransientFirestoreError(OFFLINE)).toBe(true)
    expect(isTransientFirestoreError(firebaseError('firestore/unavailable'))).toBe(true)
    expect(isTransientFirestoreError(firebaseError('deadline-exceeded'))).toBe(true)
    expect(isTransientFirestoreError(new Error('Failed to get document because the client is offline.'))).toBe(true)
  })

  it('does not treat a refusal or a bug as transient', () => {
    expect(isTransientFirestoreError(firebaseError('permission-denied'))).toBe(false)
    expect(isTransientFirestoreError(new TypeError('x is undefined'))).toBe(false)
    expect(isTransientFirestoreError(null)).toBe(false)
  })
})

describe('readWithRetry', () => {
  it('returns once the connection comes back', async () => {
    const read = jest
      .fn()
      .mockRejectedValueOnce(OFFLINE)
      .mockRejectedValueOnce(OFFLINE)
      .mockResolvedValue('profile')
    await expect(readWithRetry(read, noSleep)).resolves.toBe('profile')
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('waits between attempts with the configured backoff', async () => {
    const waits: number[] = []
    const read = jest.fn().mockRejectedValueOnce(OFFLINE).mockRejectedValueOnce(OFFLINE).mockResolvedValue(1)
    await readWithRetry(read, { delaysMs: [10, 20, 40], sleep: async (ms) => { waits.push(ms) } })
    expect(waits).toEqual([10, 20])
  })

  it('gives up with the transient error after the last delay', async () => {
    const read = jest.fn().mockRejectedValue(OFFLINE)
    await expect(readWithRetry(read, { ...noSleep, delaysMs: [1, 1] })).rejects.toBe(OFFLINE)
    expect(read).toHaveBeenCalledTimes(3)
  })

  it('rethrows a non-transient failure at once, without retrying', async () => {
    const denied = firebaseError('permission-denied')
    const read = jest.fn().mockRejectedValue(denied)
    await expect(readWithRetry(read, noSleep)).rejects.toBe(denied)
    expect(read).toHaveBeenCalledTimes(1)
  })
})

// #3302: a tab whose channel never connected fails every retry the same way;
// a fresh channel is what the retry screen's button already did by hand.
describe('readWithRecovery', () => {
  const opts = { ...noSleep, delaysMs: [1, 1] }

  it('reconnects once and reads again after the retries run out', async () => {
    const read = jest.fn().mockRejectedValueOnce(OFFLINE).mockRejectedValueOnce(OFFLINE)
      .mockRejectedValueOnce(OFFLINE).mockResolvedValue('profile')
    const reconnect = jest.fn().mockResolvedValue(undefined)
    await expect(readWithRecovery(read, reconnect, opts)).resolves.toBe('profile')
    expect(reconnect).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledTimes(4)
  })

  it('does not reconnect when a retry already succeeded', async () => {
    const read = jest.fn().mockRejectedValueOnce(OFFLINE).mockResolvedValue('profile')
    const reconnect = jest.fn()
    await expect(readWithRecovery(read, reconnect, opts)).resolves.toBe('profile')
    expect(reconnect).not.toHaveBeenCalled()
  })

  it('rethrows a refusal without reconnecting', async () => {
    const denied = firebaseError('permission-denied')
    const reconnect = jest.fn()
    await expect(readWithRecovery(jest.fn().mockRejectedValue(denied), reconnect, opts)).rejects.toBe(denied)
    expect(reconnect).not.toHaveBeenCalled()
  })

  it('still reads when the reconnect itself fails, and rethrows a last transient failure', async () => {
    const read = jest.fn().mockRejectedValue(OFFLINE)
    const reconnect = jest.fn().mockRejectedValue(new Error('terminated'))
    await expect(readWithRecovery(read, reconnect, opts)).rejects.toBe(OFFLINE)
    expect(read).toHaveBeenCalledTimes(4)
  })
})

describe('transientFailureCode', () => {
  it('tells a channel that never connected from an errored request', () => {
    expect(transientFailureCode(OFFLINE)).toBe('client_offline')
    expect(transientFailureCode(firebaseError('firestore/deadline-exceeded'))).toBe('deadline-exceeded')
    expect(transientFailureCode(firebaseError('unavailable'))).toBe('unavailable')
    expect(transientFailureCode(new Error('no code'))).toBeNull()
    expect(transientFailureCode(null)).toBeNull()
  })
})

describe('AuthGuard: profile_unavailable', () => {
  it('never redirects, so a signed-in user is not sent to /login', () => {
    expect(resolveRedirect('profile_unavailable', null)).toEqual({ redirectTo: null, remember: null })
  })
})

describe('firebaseFingerprint', () => {
  it('groups Firebase errors by scope and code, never by message', () => {
    expect(firebaseFingerprint(OFFLINE, 'auth.state_handler')).toBe('auth.state_handler:unavailable')
    expect(
      firebaseFingerprint(firebaseError('permission-denied', 'Missing or insufficient permissions.'), 'workspace_account_counts.load'),
    ).toBe('workspace_account_counts.load:permission-denied')
  })

  it('leaves non-Firebase errors to the default grouping', () => {
    expect(firebaseFingerprint(new Error('x'), 'scope')).toBeNull()
    expect(firebaseFingerprint(Object.assign(new Error('x'), { code: 'E1' }), 'scope')).toBeNull()
    expect(firebaseFingerprint('text', 'scope')).toBeNull()
  })
})
