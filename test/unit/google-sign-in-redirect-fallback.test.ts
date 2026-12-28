/**
 * Google sign-in falls back to a redirect when the browser blocks its popup.
 *
 * Firebase opens the popup only after its helper iframe has loaded; on a
 * sign-in page reached by a client-side navigation that load starts at the
 * tap, and iPhone Safari blocks the late popup. The same sign-in then goes on
 * in the tab by redirect, and the page it comes back to takes the result.
 */
import type { Auth, AuthProvider } from 'firebase/auth'

const signInWithPopup = jest.fn()
const signInWithRedirect = jest.fn()
const getRedirectResult = jest.fn()
const clearGoogleAttempt = jest.fn()
const resolver = { resolver: true }

jest.mock('firebase/auth', () => ({
  get browserPopupRedirectResolver() { return resolver },
  signInWithPopup: (...args: unknown[]) => signInWithPopup(...args),
  signInWithRedirect: (...args: unknown[]) => signInWithRedirect(...args),
  getRedirectResult: (...args: unknown[]) => getRedirectResult(...args),
}))
jest.mock('@/lib/google-attempt', () => ({ clearGoogleAttempt: () => clearGoogleAttempt() }))

import { completeGooglePopupRedirect, signInWithGooglePopupOrRedirect } from '@/lib/google-sign-in'

const auth = { name: 'auth' } as unknown as Auth
const provider = { providerId: 'google.com' } as unknown as AuthProvider
const firebaseError = (code: string) => Object.assign(new Error(`Firebase: Error (${code}).`), { code })

// The helper iframe's own recovery is `auth-iframe-recovery.test.ts`.
const g = globalThis as { document?: unknown; window?: unknown }

beforeEach(() => {
  jest.resetAllMocks()
  g.document = { querySelector: () => null }
  g.window = { location: { origin: 'https://antwork.io' } }
})

afterEach(() => {
  delete g.document
  delete g.window
})

describe('signInWithGooglePopupOrRedirect', () => {
  it('returns the popup result and never redirects when the popup opens', async () => {
    const credential = { user: { uid: 'u1' } }
    signInWithPopup.mockResolvedValue(credential)

    await expect(signInWithGooglePopupOrRedirect(auth, provider)).resolves.toBe(credential)
    expect(signInWithPopup).toHaveBeenCalledWith(auth, provider, resolver)
    expect(signInWithRedirect).not.toHaveBeenCalled()
  })

  it('goes on by redirect, with the resolver, when the popup is blocked', async () => {
    signInWithPopup.mockRejectedValue(firebaseError('auth/popup-blocked'))
    // A started redirect never settles: the page is leaving.
    signInWithRedirect.mockReturnValue(new Promise(() => {}))

    let settled = false
    void signInWithGooglePopupOrRedirect(auth, provider).then(
      () => { settled = true },
      () => { settled = true },
    )
    await new Promise((resolve) => setImmediate(resolve))

    expect(signInWithRedirect).toHaveBeenCalledWith(auth, provider, resolver)
    // Leaving for Google is not an unfinished attempt on the page it returns to.
    expect(clearGoogleAttempt).toHaveBeenCalledTimes(1)
    expect(settled).toBe(false)
  })

  it('rethrows the blocked popup when the redirect cannot start, so the page still explains it', async () => {
    const blocked = firebaseError('auth/popup-blocked')
    signInWithPopup.mockRejectedValue(blocked)
    signInWithRedirect.mockRejectedValue(firebaseError('auth/web-storage-unsupported'))

    await expect(signInWithGooglePopupOrRedirect(auth, provider)).rejects.toBe(blocked)
  })

  it('does not redirect for any other popup failure', async () => {
    for (const code of ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/network-request-failed']) {
      const error = firebaseError(code)
      signInWithPopup.mockRejectedValueOnce(error)
      await expect(signInWithGooglePopupOrRedirect(auth, provider)).rejects.toBe(error)
    }
    expect(signInWithRedirect).not.toHaveBeenCalled()
    expect(clearGoogleAttempt).not.toHaveBeenCalled()
  })
})

describe('completeGooglePopupRedirect', () => {
  it('reads the redirect result with the same resolver', async () => {
    const credential = { user: { uid: 'u1' } }
    getRedirectResult.mockResolvedValue(credential)

    await expect(completeGooglePopupRedirect(auth)).resolves.toBe(credential)
    expect(getRedirectResult).toHaveBeenCalledWith(auth, resolver)
  })

  it('is null on a page load that is not a return from Google', async () => {
    getRedirectResult.mockResolvedValue(null)
    await expect(completeGooglePopupRedirect(auth)).resolves.toBeNull()
  })
})

describe('the sign-in pages', () => {
  const { readFileSync } = jest.requireActual<typeof import('fs')>('fs')
  const { join } = jest.requireActual<typeof import('path')>('path')
  const read = (rel: string) => readFileSync(join(process.cwd(), rel), 'utf8')

  it('both take the result of a Google redirect when they load', () => {
    for (const page of ['src/app/[locale]/(public)/login/page.tsx', 'src/app/[locale]/(public)/oauth/consent/consent-screen.tsx']) {
      expect(read(page)).toMatch(/await completeGoogleRedirect\(\)/)
    }
  })
})
