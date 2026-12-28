/**
 * A failed load of Firebase's helper iframe does not block Google sign-in for
 * the rest of the page's life (#437).
 *
 * Firebase opens the popup without noticing that the iframe got an error page
 * and never requests it again, so the popup came back from Google to a page
 * that could not hear it, and each new try only cancelled the one before
 * (`auth/cancelled-popup-request`).
 */
import type { Auth, AuthProvider } from 'firebase/auth'

const signInWithPopup = jest.fn()
jest.mock('firebase/auth', () => ({
  browserPopupRedirectResolver: {},
  signInWithPopup: (...args: unknown[]) => signInWithPopup(...args),
  signInWithRedirect: jest.fn(),
  getRedirectResult: jest.fn(),
}))

import { signInWithGooglePopupOrRedirect } from '@/lib/google-sign-in'

const ORIGIN = 'https://antwork.io'
const SRC = `${ORIGIN}/__/auth/iframe?apiKey=k#id=I0_1&rpctoken=2`
const g = globalThis as { document?: unknown; window?: unknown }

type Helper = { href?: string; readyState?: string; fireauth?: object }

/** The iframe as the page sees it. A browser error page throws on any look inside. */
function iframeWith(helper: Helper | 'browser-error-page') {
  const srcs: string[] = []
  let listeners: Array<() => void> = []
  const iframe = {
    get src() { return srcs[srcs.length - 1] ?? SRC },
    set src(value: string) { srcs.push(value) },
    addEventListener: (_: string, listener: () => void) => { listeners.push(listener) },
    contentWindow:
      helper === 'browser-error-page'
        ? { get location(): never { throw new Error('SecurityError') } }
        : {
            location: { href: helper.href ?? SRC },
            document: { readyState: helper.readyState ?? 'complete' },
            fireauth: helper.fireauth,
          },
  }
  /** The browser finishes loading what `src` names; listeners are `once`. */
  const load = async () => {
    const due = listeners
    listeners = []
    due.forEach((listener) => listener())
    await new Promise((resolve) => setImmediate(resolve))
  }
  return { iframe, srcs, load }
}

const querySelector = jest.fn()
const tap = () => signInWithGooglePopupOrRedirect({} as Auth, {} as AuthProvider)
const credential = { user: { uid: 'u1' } }

beforeEach(() => {
  jest.resetAllMocks()
  g.document = { querySelector }
  g.window = { location: { origin: ORIGIN } }
})
afterEach(() => {
  jest.useRealTimers()
  delete g.document
  delete g.window
})

it.each([
  ['our server answered an error', {}],
  ['the request got no answer at all', 'browser-error-page'],
] as const)('a second try loads the iframe again, then opens the popup and signs in, when %s', async (_, helper) => {
  const failed = iframeWith(helper)
  // The first try never hears from its popup; the second cancels it, as Firebase does.
  let cancelFirst: (error: Error) => void = () => {}
  signInWithPopup
    .mockImplementationOnce(() => new Promise((_resolve, reject) => { cancelFirst = reject }))
    .mockImplementationOnce(async () => {
      cancelFirst(Object.assign(new Error('x'), { code: 'auth/cancelled-popup-request' }))
      return credential
    })

  querySelector.mockReturnValueOnce(null).mockReturnValueOnce(failed.iframe)
  const first = expect(tap()).rejects.toMatchObject({ code: 'auth/cancelled-popup-request' })
  const second = tap()

  expect(failed.srcs).toEqual(['about:blank'])
  await failed.load()
  expect(failed.srcs).toEqual(['about:blank', SRC])
  // Not before it has loaded: a popup opened from the same tap holds the load back.
  expect(signInWithPopup).toHaveBeenCalledTimes(1)
  await failed.load()

  await expect(second).resolves.toBe(credential)
  await first
})

it('opens the popup anyway when the iframe does not load again in time', async () => {
  jest.useFakeTimers()
  signInWithPopup.mockResolvedValue(credential)
  querySelector.mockReturnValue(iframeWith({}).iframe)
  const attempt = tap()
  await jest.advanceTimersByTimeAsync(2900)
  expect(signInWithPopup).not.toHaveBeenCalled()
  await jest.advanceTimersByTimeAsync(200)
  await expect(attempt).resolves.toBe(credential)
})

it.each([
  ['works', { fireauth: {} }],
  ['is still waiting for its first answer', { href: 'about:blank' }],
  ['is still loading its script', { readyState: 'loading' }],
])('leaves an iframe that %s alone, and opens the popup within the tap', (_, helper) => {
  const { iframe, srcs } = iframeWith(helper)
  querySelector.mockReturnValue(iframe)
  signInWithPopup.mockResolvedValue(credential)
  void tap()
  // Synchronous: iPhone Safari blocks a popup opened after the tap (#185, #281).
  expect(signInWithPopup).toHaveBeenCalledTimes(1)
  expect(srcs).toEqual([])
})

it('looks only at an iframe on the page’s own origin', async () => {
  querySelector.mockReturnValue(null)
  await tap()
  expect(querySelector).toHaveBeenCalledWith(`iframe[src^="${ORIGIN}/__/auth/iframe"]`)
})
