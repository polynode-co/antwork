/**
 * Which flow Connect Instagram takes (`instagram-login-variant.ts`): testers
 * and client links fixed, a reconnect kept on its account's flow, a workspace
 * that already holds Instagram kept on it, and only a new connect split by
 * the `instagram-unified-login` flag, failing closed to Instagram Login.
 */
const TESTER = 'TestUid020000000000000000000'

type Doc = Record<string, unknown> & { id: string }
const docs: Doc[] = []
let failReads = false
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      const filters: Record<string, unknown> = {}
      const query = {
        where: (field: string, _op: string, value: unknown) => {
          filters[field] = value
          return query
        },
        limit: () => query,
        get: async () => {
          if (failReads) throw new Error('firestore down')
          const hits = docs.filter((d) => Object.entries(filters).every(([k, v]) => d[k] === v))
          return { empty: hits.length === 0, docs: hits.map((d) => ({ id: d.id, data: () => d })) }
        },
      }
      return {
        ...query,
        doc: (id: string) => ({
          get: async () => {
            if (failReads) throw new Error('firestore down')
            const d = docs.find((x) => x.id === id)
            return { id, exists: !!d, data: () => d }
          },
        }),
      }
    },
  }),
}))

let flagValue: boolean | string | undefined = false
let flagBehaviour: 'answer' | 'throw' | 'hang' = 'answer'
let hasClient = true
const evaluateFlags = jest.fn(async () => {
  if (flagBehaviour === 'throw') throw new Error('flags 500')
  if (flagBehaviour === 'hang') return new Promise<never>(() => {})
  return { getFlag: (key: string) => (key === 'instagram-unified-login' ? flagValue : undefined) }
})
jest.mock('@/lib/posthog-server-client', () => ({
  getPostHogServerClient: () => (hasClient ? { evaluateFlags } : null),
}))

import {
  INSTAGRAM_UNIFIED_FLAG_TIMEOUT_MS,
  instagramLoginVariant,
  wantsUnifiedOptIn,
  wantsInstagramLogin,
  readUnifiedHandoff,
  signUnifiedHandoff,
} from '@/lib/socials/instagram-login-variant'
import { verifyConnectState } from '@/lib/socials/oauth-state'

const decide = (userId: string | null, extra: Partial<Parameters<typeof instagramLoginVariant>[1]> = {}) =>
  instagramLoginVariant(userId, { workspaceId: 'ws1', ...extra })

let warn: jest.SpyInstance
beforeEach(() => {
  docs.length = 0
  failReads = false
  flagValue = false
  flagBehaviour = 'answer'
  hasClient = true
  evaluateFlags.mockClear()
  process.env.MCP_CONNECT_SECRET = 'test-secret'
  warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  warn.mockRestore()
  jest.useRealTimers()
})

describe('instagramLoginVariant', () => {
  it('always sends a tester to Unified Login, without asking the flag', async () => {
    docs.push({ id: 'd1', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login' })
    expect(await decide(TESTER)).toEqual({ variant: 'unified', source: 'tester' })
    expect(evaluateFlags).not.toHaveBeenCalled()
  })

  it('keeps a client link on Instagram Login, a tester included, even with the flag on', async () => {
    flagValue = true
    expect(await decide(TESTER, { clientLinkId: 'link1' })).toEqual({ variant: 'instagram', source: 'client_link' })
    expect(await decide('client:abc')).toEqual({ variant: 'instagram', source: 'client_link' })
    expect(evaluateFlags).not.toHaveBeenCalled()
  })

  it("reconnects an account on its own flow, whatever the flag says", async () => {
    docs.push({ id: 'uni', workspaceId: 'ws1', platform: 'instagram', loginType: 'unified_login' })
    docs.push({ id: 'igl', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login' })
    docs.push({ id: 'old', workspaceId: 'ws1', platform: 'instagram' })
    docs.push({ id: 'elsewhere', workspaceId: 'ws2', platform: 'instagram', loginType: 'unified_login' })
    flagValue = true
    const reconnect = (reauthAccountId: string | null) => decide('someone', { isReconnect: true, reauthAccountId })
    expect(await reconnect('uni')).toEqual({ variant: 'unified', source: 'reconnect' })
    flagValue = false
    expect(await reconnect('uni')).toEqual({ variant: 'unified', source: 'reconnect' })
    flagValue = true
    expect(await reconnect('igl')).toEqual({ variant: 'instagram', source: 'reconnect' })
    expect(await reconnect('old')).toEqual({ variant: 'instagram', source: 'reconnect' })
    // Another workspace's doc, a missing one, or a reconnect naming none: Instagram Login.
    expect(await reconnect('elsewhere')).toEqual({ variant: 'instagram', source: 'reconnect' })
    expect(await reconnect('missing')).toEqual({ variant: 'instagram', source: 'reconnect' })
    expect(await reconnect(null)).toEqual({ variant: 'instagram', source: 'reconnect' })
    expect(evaluateFlags).not.toHaveBeenCalled()
  })

  it("honours loginVia=instagram over the flag and a Unified tester, for a portfolio the user won't use", async () => {
    flagValue = true
    expect(await decide('someone', { optOut: true })).toEqual({ variant: 'instagram', source: 'opt_out' })
    expect(evaluateFlags).not.toHaveBeenCalled()
    expect(wantsInstagramLogin(new URLSearchParams('loginVia=instagram'))).toBe(true)
    for (const q of ['loginVia=unified', 'loginVia=Instagram', '']) {
      expect(wantsInstagramLogin(new URLSearchParams(q))).toBe(false)
    }
  })

  it('honours an explicit opt-in over the flag and over an Instagram Login reconnect, never for a client link', async () => {
    docs.push({ id: 'igl', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login' })
    flagValue = false
    expect(await decide('someone', { optIn: true })).toEqual({ variant: 'unified', source: 'opt_in' })
    expect(await decide('someone', { optIn: true, isReconnect: true, reauthAccountId: 'igl' })).toEqual({ variant: 'unified', source: 'opt_in' })
    expect(await decide('someone', { optIn: true, clientLinkId: 'link1' })).toEqual({ variant: 'instagram', source: 'client_link' })
    expect(await decide('client:abc', { optIn: true })).toEqual({ variant: 'instagram', source: 'client_link' })
    // Without it, the same reconnect stays on Instagram Login.
    expect(await decide('someone', { isReconnect: true, reauthAccountId: 'igl' })).toEqual({ variant: 'instagram', source: 'reconnect' })
    expect(evaluateFlags).not.toHaveBeenCalled()
  })

  it('reads the opt-in from loginVia=unified exactly', () => {
    expect(wantsUnifiedOptIn(new URLSearchParams('loginVia=unified'))).toBe(true)
    for (const q of ['', 'loginVia=Unified', 'loginVia=facebook', 'loginVia=unified%20', 'loginvia=unified']) {
      expect(wantsUnifiedOptIn(new URLSearchParams(q))).toBe(false)
    }
  })

  it('keeps a workspace that already holds Instagram on that flow, so no account moves', async () => {
    flagValue = true
    docs.push({ id: 'igl', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login', isActive: false })
    expect(await decide('someone')).toEqual({ variant: 'instagram', source: 'existing_account' })
    docs.length = 0
    flagValue = false
    docs.push({ id: 'uni', workspaceId: 'ws1', platform: 'instagram', loginType: 'unified_login' })
    expect(await decide('someone')).toEqual({ variant: 'unified', source: 'existing_account' })
    docs.push({ id: 'igl', workspaceId: 'ws1', platform: 'instagram', loginType: 'instagram_business_login' })
    expect(await decide('someone')).toEqual({ variant: 'instagram', source: 'existing_account' })
    expect(evaluateFlags).not.toHaveBeenCalled()
  })

  it('splits a new connect by the flag, for the Firebase uid', async () => {
    docs.push({ id: 'li', workspaceId: 'ws1', platform: 'linkedin' })
    flagValue = true
    expect(await decide('uid-1')).toEqual({ variant: 'unified', source: 'flag' })
    expect(evaluateFlags).toHaveBeenCalledWith('uid-1', { flagKeys: ['instagram-unified-login'] })
    flagValue = 'test' // a multivariate value still means on
    expect(await decide('uid-1')).toEqual({ variant: 'unified', source: 'flag' })
    flagValue = false
    expect(await decide('uid-1')).toEqual({ variant: 'instagram', source: 'flag' })
  })

  it('fails closed to Instagram Login when the flag errors, is missing, or there is no client', async () => {
    flagBehaviour = 'throw'
    expect(await decide('uid-1')).toEqual({ variant: 'instagram', source: 'fallback' })
    flagBehaviour = 'answer'
    flagValue = undefined
    expect(await decide('uid-1')).toEqual({ variant: 'instagram', source: 'fallback' })
    hasClient = false
    flagValue = true
    expect(await decide('uid-1')).toEqual({ variant: 'instagram', source: 'fallback' })
  })

  it('stops waiting for the flag after the timeout', async () => {
    jest.useFakeTimers()
    flagBehaviour = 'hang'
    const pending = decide('uid-1')
    await jest.advanceTimersByTimeAsync(INSTAGRAM_UNIFIED_FLAG_TIMEOUT_MS + 1)
    expect(await pending).toEqual({ variant: 'instagram', source: 'fallback' })
  })

  it('fails closed when the account read fails, without asking the flag', async () => {
    failReads = true
    flagValue = true
    expect(await decide('uid-1')).toEqual({ variant: 'instagram', source: 'fallback' })
    expect(await decide('uid-1', { isReconnect: true, reauthAccountId: 'uni' })).toEqual({
      variant: 'instagram',
      source: 'fallback',
    })
    expect(evaluateFlags).not.toHaveBeenCalled()
  })
})

describe('Unified Login handoff', () => {
  it('is honoured only for the user it was minted for, and is never an OAuth state', () => {
    const token = signUnifiedHandoff('uid-1', 'flag')!
    expect(readUnifiedHandoff(token, 'uid-1')).toBe('flag')
    expect(readUnifiedHandoff(token, 'uid-2')).toBeNull()
    expect(readUnifiedHandoff(`${token}x`, 'uid-1')).toBeNull()
    expect(readUnifiedHandoff(null, 'uid-1')).toBeNull()
    // No workspaceId in it, so a callback refuses it as a state.
    expect(verifyConnectState<{ workspaceId?: string }>(token)?.workspaceId).toBeUndefined()
  })
})
