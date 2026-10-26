/**
 * The signup gate: a brand-new account with a throwaway inbox, or the fourth
 * new account from one IP in a day, gets no workspace until reviewed.
 */

const store = new Map<string, Record<string, unknown>>()
let authUser: { email: string | null; displayName: string | null; metadata: { creationTime: string } }

const docRef = (path: string) => ({
  get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
  set: async (data: Record<string, unknown>) => void store.set(path, data),
  path,
})

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => ({ doc: (id: string) => docRef(`${name}/${id}`) }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        set: (ref: { path: string }, data: Record<string, unknown>) => void store.set(ref.path, data),
      }),
  }),
  getAdminAuth: () => ({ getUser: async () => authUser }),
}))
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/admin-notice', () => ({ sendAdminNotice: jest.fn(async () => undefined) }))

import { checkNewSignup, isDisposableEmail, isSignupHeldError, SignupHeldError } from '@/lib/signup-gate'
import { captureServer } from '@/lib/server-analytics'
import { sendAdminNotice } from '@/lib/admin-notice'

const NOW = Date.parse('2026-10-15T12:00:00Z')
const fresh = (email: string | null = 'ana@gmail.com') => {
  authUser = { email, displayName: 'Ana', metadata: { creationTime: new Date(NOW - 60_000).toUTCString() } }
}

beforeEach(() => {
  store.clear()
  jest.clearAllMocks()
  fresh()
})

describe('signals', () => {
  it('knows throwaway inboxes, subdomains included, and nothing else', () => {
    expect(isDisposableEmail('x@mailinator.com')).toBe(true)
    expect(isDisposableEmail('x@eu.yopmail.com')).toBe(true)
    expect(isDisposableEmail('x@gmail.com')).toBe(false)
    expect(isDisposableEmail(null)).toBe(false)
  })
})

describe('checkNewSignup', () => {
  it('passes a normal new account and records it', async () => {
    expect(await checkNewSignup('u1', '1.2.3.4', NOW)).toEqual({ held: false })
    expect(store.get('signup_checks/u1')?.status).toBe('passed')
  })

  it('holds a throwaway inbox, tells the admin, and stays held', async () => {
    fresh('bot@mailinator.com')
    expect(await checkNewSignup('u1', null, NOW)).toEqual({ held: true, reason: 'disposable_email' })
    expect(captureServer).toHaveBeenCalledWith('u1', 'signup_held', { reason: 'disposable_email', path: 'mcp' })
    expect(sendAdminNotice).toHaveBeenCalledTimes(1)
    expect(sendAdminNotice).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'signup_held', lines: expect.arrayContaining([['Reason', 'disposable_email'], ['User ID', 'u1']]) })
    )
    fresh('bot@mailinator.com')
    expect(await checkNewSignup('u1', null, NOW)).toEqual({ held: true, reason: 'disposable_email' })
    expect(sendAdminNotice).toHaveBeenCalledTimes(1)
  })

  it('holds the fourth new account from one IP in a day, not a retry of an earlier one', async () => {
    for (const uid of ['a', 'b', 'c']) expect((await checkNewSignup(uid, '9.9.9.9', NOW)).held).toBe(false)
    expect(await checkNewSignup('d', '9.9.9.9', NOW)).toEqual({ held: true, reason: 'ip_velocity' })
    store.delete('signup_checks/a')
    expect((await checkNewSignup('a', '9.9.9.9', NOW)).held).toBe(false)
    // A new day starts a new count.
    expect((await checkNewSignup('e', '9.9.9.9', NOW + 86_400_000)).held).toBe(false)
  })

  it('never checks an account older than the window', async () => {
    authUser = { email: 'old@mailinator.com', displayName: null, metadata: { creationTime: new Date(NOW - 3 * 86_400_000).toUTCString() } }
    expect(await checkNewSignup('old', '9.9.9.9', NOW)).toEqual({ held: false })
  })

  it('releases when an admin marks the check passed', async () => {
    store.set('signup_checks/u1', { status: 'passed' })
    fresh('bot@mailinator.com')
    expect(await checkNewSignup('u1', null, NOW)).toEqual({ held: false })
  })

  it('brands its refusal so it survives chunk boundaries', () => {
    expect(isSignupHeldError(new SignupHeldError('ip_velocity'))).toBe(true)
    expect(isSignupHeldError({ code: 'SIGNUP_HELD' })).toBe(true)
    expect(isSignupHeldError(new Error('x'))).toBe(false)
  })
})
