/**
 * @jest-environment jsdom
 */
/**
 * Signing out or switching account while the profile is still loading (#449).
 *
 * Firebase drops the token before anything else, so the read in flight is
 * refused. The run of the auth-state handler that started it is over: it must
 * neither report that refusal nor touch the state the next run owns.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

type FakeUser = { uid: string; email: string; metadata: object; providerData: []; getIdToken: () => Promise<string> }

let mockEmit: (user: FakeUser | null) => Promise<void>
const mockReadUser = jest.fn()
const mockReport = jest.fn()
const mockIdentify = jest.fn()

jest.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, next: typeof mockEmit) => {
    mockEmit = next
    return () => undefined
  },
  signOut: jest.fn(),
}))
jest.mock('@/lib/firebase-auth', () => ({ auth: { currentUser: null }, googleProvider: {} }))
jest.mock('@/lib/resolve-auth', () => ({ resolveAuth: (instance: unknown) => instance }))
jest.mock('@/lib/profile-store', () => ({ readUser: (uid: string) => mockReadUser(uid) }))
jest.mock('@/lib/config', () => ({ getConfig: () => ({ devAllowlist: false }) }))
jest.mock('@/lib/google-sign-in', () => ({}))
jest.mock('@/lib/session-revoked', () => ({ installRevokedSessionSignOut: jest.fn() }))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))
jest.mock('@/lib/error-reporting', () => ({
  reportHandledError: (...args: unknown[]) => mockReport(...args),
  unattendedReason: () => null,
}))
jest.mock('@/lib/analytics', () => ({
  posthogAnalytics: { identify: (...args: unknown[]) => mockIdentify(...args), reset: jest.fn() },
  trackEvent: jest.fn(),
}))

import { AuthProvider, useAuth } from '@/components/auth/auth-context'
import { auth } from '@/lib/firebase-auth'

const mockAuth = auth as unknown as { currentUser: FakeUser | null }

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const person = (uid: string): FakeUser => ({
  uid,
  email: `${uid}@example.com`,
  metadata: {},
  providerData: [],
  getIdToken: async () => 'token',
})
const snapshot = (uid: string) => ({ exists: () => true, data: () => ({ uid, email: `${uid}@example.com` }) })
const denied = () =>
  Object.assign(new Error('Missing or insufficient permissions.'), { name: 'FirebaseError', code: 'permission-denied' })

function pendingRead() {
  let resolve!: (value: unknown) => void
  let reject!: (error: unknown) => void
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

let seen: ReturnType<typeof useAuth>
function Probe() {
  seen = useAuth()
  return null
}

/** Firebase's order: `currentUser` changes first, then the listener runs. */
async function become(user: FakeUser | null) {
  await act(async () => {
    mockAuth.currentUser = user
    void mockEmit(user)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}
async function settle(run: () => void) {
  await act(async () => {
    run()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('a profile load overtaken by a sign-out or an account switch', () => {
  let root: Root

  beforeEach(async () => {
    jest.clearAllMocks()
    mockAuth.currentUser = null
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    global.fetch = jest.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch
    root = createRoot(document.createElement('div'))
    await act(async () => { root.render(<AuthProvider><Probe /></AuthProvider>) })
  })
  afterEach(async () => {
    await act(async () => { root.unmount() })
    jest.restoreAllMocks()
  })

  it('does not report the refused read, and ends signed out', async () => {
    const read = pendingRead()
    mockReadUser.mockReturnValueOnce(read.promise)
    await become(person('first'))
    expect(mockReadUser).toHaveBeenCalledTimes(1)

    await become(null)
    await settle(() => read.reject(denied()))

    expect(mockReport).not.toHaveBeenCalled()
    expect(seen.user).toBeNull()
    expect(seen.loading).toBe(false)
  })

  it('does not report a refusal that lands before the listener hears of the sign-out', async () => {
    const read = pendingRead()
    mockReadUser.mockReturnValueOnce(read.promise)
    await become(person('first'))

    await settle(() => {
      mockAuth.currentUser = null
      read.reject(denied())
    })
    expect(mockReport).not.toHaveBeenCalled()

    await become(null)
    expect(seen.user).toBeNull()
    expect(seen.loading).toBe(false)
  })

  it('leaves the next account signed in when the last one\'s read is refused late', async () => {
    const read = pendingRead()
    mockReadUser.mockReturnValueOnce(read.promise).mockResolvedValueOnce(snapshot('second'))
    await become(person('first'))
    await become(null)
    await become(person('second'))
    await settle(() => read.reject(denied()))

    expect(mockReport).not.toHaveBeenCalled()
    expect(seen.user?.uid).toBe('second')
    expect(seen.userProfile?.email).toBe('second@example.com')
  })

  it('does not bring back the profile or the analytics identity after a sign-out', async () => {
    const read = pendingRead()
    mockReadUser.mockReturnValueOnce(read.promise)
    await become(person('first'))
    await become(null)
    await settle(() => read.resolve(snapshot('first')))

    expect(seen.userProfile).toBeNull()
    expect(mockIdentify).not.toHaveBeenCalled()
  })

  it('still reports a refusal for the account that is signed in', async () => {
    mockReadUser.mockRejectedValueOnce(denied())
    await become(person('first'))

    expect(mockReport).toHaveBeenCalledWith(expect.objectContaining({ code: 'permission-denied' }), 'auth.state_handler')
    expect(seen.loading).toBe(false)
  })
})
