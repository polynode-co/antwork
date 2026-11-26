const getApps = jest.fn()
const getAuth = jest.fn()
jest.mock('firebase/app', () => ({ getApps: () => getApps() }))
jest.mock('firebase/auth', () => ({ getAuth: () => getAuth() }))

import type { Auth } from 'firebase/auth'
import { resolveAuth } from '@/lib/resolve-auth'

describe('resolveAuth (#3426)', () => {
  const imported = { name: 'imported' } as unknown as Auth
  const registered = { name: 'registered' } as unknown as Auth

  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
  })

  it('uses the imported instance when there is one', () => {
    expect(resolveAuth(imported)).toBe(imported)
    expect(getAuth).not.toHaveBeenCalled()
  })

  it('falls back to the instance Firebase registered when the binding reads undefined', () => {
    getApps.mockReturnValue([{}])
    getAuth.mockReturnValue(registered)
    expect(resolveAuth(undefined)).toBe(registered)
  })

  it('answers null, never a fresh Auth, when no Firebase app exists', () => {
    getApps.mockReturnValue([])
    expect(resolveAuth(undefined)).toBeNull()
    expect(getAuth).not.toHaveBeenCalled()
  })
})
