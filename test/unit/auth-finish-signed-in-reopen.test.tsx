/**
 * @jest-environment jsdom
 */
/**
 * the email sign-in link removes the stored address once it
 * has signed someone in, so opening the same link again in that browser asked
 * for the address before looking at the auth state. Someone already signed in
 * is now tried with their own address first: a spent link sends them on, a
 * link for another address still asks, and a signed-out reader still asks.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const push = jest.fn()
const emailPrompted = jest.fn()
const completed = jest.fn()
const failed = jest.fn()

interface AuthState {
  user: { email: string | null } | null
  loading: boolean
  completeSignInWithEmailLink: jest.Mock
}
let auth: AuthState

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('returnUrl=/oauth/consent?req=r1&lid=link-1'),
}))
jest.mock('@/i18n/routing', () => ({ useRouter: () => ({ push }) }))
jest.mock('@/components/auth/auth-context', () => ({
  EMAIL_FOR_SIGNIN_KEY: 'antwork_email_for_signin',
  SIGN_IN_LINK_ID_PARAM: 'lid',
  useAuth: () => ({
    ...auth,
    isEmailSignInLink: () => true,
    sendSignInLink: jest.fn(),
  }),
}))
jest.mock('@/lib/analytics', () => ({
  authAnalytics: {
    magicLinkOpened: jest.fn(),
    emailPrompted: (...a: unknown[]) => emailPrompted(...a),
    completed: (...a: unknown[]) => completed(...a),
    failed: (...a: unknown[]) => failed(...a),
    attempted: jest.fn(),
    magicLinkSent: jest.fn(),
  },
}))
jest.mock('@/lib/error-reporting', () => ({ reportHandledError: jest.fn() }))
jest.mock('@/components/ui/antwork-logo', () => ({ AntworkLogo: () => null }))
jest.mock('@/components/ui/branded-loading', () => ({ BrandedLoading: () => <div data-testid="loading" /> }))

import AuthFinishPage from '@/app/[locale]/(public)/auth/finish/page'
import { EMAIL_REQUIRED_CODE } from '@/lib/auth-error'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SIGNED_IN = 'reader@example.com'

function authError(code: string) {
  return Object.assign(new Error(code), { code })
}

/** The link as this browser sees it: no stored address; with one, what Firebase answers. */
function linkAnswering(withAddress: (email: string) => Promise<unknown>) {
  return jest.fn((email?: string) =>
    email ? withAddress(email) : Promise.reject(authError(EMAIL_REQUIRED_CODE)),
  )
}

let container: HTMLElement
let root: Root

beforeEach(() => {
  jest.clearAllMocks()
  window.localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function render() {
  await act(async () => {
    root.render(<AuthFinishPage />)
  })
  // Let the completion attempts settle.
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

const prompt = () => container.querySelector('#confirmEmail')

it('sends a signed-in reader on from a spent link without asking for the address', async () => {
  auth = {
    user: { email: SIGNED_IN },
    loading: false,
    completeSignInWithEmailLink: linkAnswering(() => Promise.reject(authError('auth/invalid-action-code'))),
  }
  await render()

  expect(auth.completeSignInWithEmailLink).toHaveBeenLastCalledWith(SIGNED_IN)
  expect(prompt()).toBeNull()
  expect(emailPrompted).not.toHaveBeenCalled()
  expect(push).toHaveBeenCalledWith('/oauth/consent?req=r1', undefined)
})

it('waits for the auth state before deciding', async () => {
  auth = {
    user: null,
    loading: true,
    completeSignInWithEmailLink: linkAnswering(() => Promise.reject(authError('auth/invalid-action-code'))),
  }
  await render()
  expect(prompt()).toBeNull()
  expect(emailPrompted).not.toHaveBeenCalled()

  auth = { ...auth, user: { email: SIGNED_IN }, loading: false }
  await render()

  expect(prompt()).toBeNull()
  expect(push).toHaveBeenCalledWith('/oauth/consent?req=r1', undefined)
})

it('signs a signed-in reader in with an unused link sent to their own address', async () => {
  auth = {
    user: { email: SIGNED_IN },
    loading: false,
    completeSignInWithEmailLink: linkAnswering((email) =>
      email === SIGNED_IN ? Promise.resolve({}) : Promise.reject(authError('auth/invalid-email')),
    ),
  }
  await render()

  expect(completed).toHaveBeenCalledWith('email', 'link-1')
  expect(prompt()).toBeNull()
  expect(push).toHaveBeenCalledWith('/oauth/consent?req=r1', undefined)
})

it('still asks a signed-in reader when the link was sent to another address', async () => {
  auth = {
    user: { email: SIGNED_IN },
    loading: false,
    completeSignInWithEmailLink: linkAnswering(() => Promise.reject(authError('auth/invalid-email'))),
  }
  await render()

  expect(prompt()).not.toBeNull()
  // Today's prompt, not the "that is not the address" correction.
  expect(container.querySelector('[role="alert"]')).toBeNull()
  expect((prompt() as HTMLInputElement).value).toBe('')
  expect(emailPrompted).toHaveBeenCalledWith('link-1')
  expect(failed).not.toHaveBeenCalled()
  expect(push).not.toHaveBeenCalled()
})

it('still asks a signed-out reader', async () => {
  auth = {
    user: null,
    loading: false,
    completeSignInWithEmailLink: linkAnswering(() => Promise.resolve({})),
  }
  await render()

  expect(prompt()).not.toBeNull()
  expect(auth.completeSignInWithEmailLink).toHaveBeenCalledTimes(1)
  expect(auth.completeSignInWithEmailLink).toHaveBeenCalledWith(undefined)
  expect(emailPrompted).toHaveBeenCalledWith('link-1')
  expect(push).not.toHaveBeenCalled()
})
