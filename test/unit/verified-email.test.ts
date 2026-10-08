/**
 * Unverified-email sign-ins are refused everywhere: an account made with
 * email+password through Firebase's REST API is unverified, and must not be
 * able to connect an MCP client or do anything else.
 */
import { NextRequest } from 'next/server'
import { requiresEmailVerification } from '@/lib/email-verification'

const verifyIdToken = jest.fn()
jest.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken }) }))
jest.mock('firebase-admin/firestore', () => ({ getFirestore: () => ({}) }))
jest.mock('firebase-admin/storage', () => ({ getStorage: () => ({}) }))
jest.mock('firebase-admin/app', () => ({
  getApp: () => ({}),
  getApps: () => [{}],
  initializeApp: jest.fn(),
  cert: jest.fn(),
  applicationDefault: jest.fn(),
}))

beforeEach(() => verifyIdToken.mockReset())

describe('assertVerifiedEmail', () => {
  it('passes a verified token and refuses everything else', async () => {
    const { assertVerifiedEmail } = await import('@/lib/firebase-admin')
    expect(assertVerifiedEmail({ uid: 'a', email_verified: true })).toEqual({ uid: 'a', email_verified: true })
    expect(() => assertVerifiedEmail({ uid: 'a', email_verified: false })).toThrow('EMAIL_NOT_VERIFIED')
    expect(() => assertVerifiedEmail({ uid: 'a' } as { uid: string; email_verified?: boolean })).toThrow('EMAIL_NOT_VERIFIED')
  })
})

describe('verifyAuth', () => {
  const req = () => new NextRequest('https://antwork.io/api/x', { headers: { Authorization: 'Bearer t' } })

  it('accepts a verified sign-in', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'u1', email_verified: true })
    const { verifyAuth } = await import('@/lib/api-auth')
    await expect(verifyAuth(req())).resolves.toMatchObject({ userId: 'u1' })
  })

  it('answers an unverified sign-in exactly like a bad token', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'u2', email_verified: false })
    const err = jest.spyOn(console, 'error').mockImplementation(() => {})
    const { verifyAuth } = await import('@/lib/api-auth')
    await expect(verifyAuth(req())).rejects.toThrow('UNAUTHORIZED_INVALID_TOKEN')
    err.mockRestore()
  })
})

describe('requiresEmailVerification', () => {
  it('only flags an unverified, non-OAuth user', () => {
    expect(requiresEmailVerification({ emailVerified: false, providerData: [{ providerId: 'password' }] })).toBe(true)
    expect(requiresEmailVerification({ emailVerified: true, providerData: [{ providerId: 'password' }] })).toBe(false)
    expect(requiresEmailVerification({ emailVerified: false, providerData: [{ providerId: 'google.com' }] })).toBe(false)
  })
})
