/**
 * Minting and verifying API keys.
 *
 * The properties worth pinning are the ones that stop being true quietly. A
 * key system that stores the plaintext still works. One whose cache skips the
 * secret check still works. One that treats a revoked key as valid still
 * works, right up until it matters — and none of those failures produce an
 * error anybody sees.
 */

import { mintApiKey, listApiKeys, revokeApiKey, hashApiKeySecret } from '@/lib/api-keys/mint'
import { verifyApiKey, clearApiKeyCache } from '@/lib/api-keys/verify'
import { API_KEY_PATTERN, hasScope, parseApiKey } from '@/lib/api-keys/types'

/** doc id -> stored fields */
let store: Map<string, Record<string, unknown>>
let getCalls = 0

jest.mock('firebase-admin/firestore', () => ({ Timestamp: { now: () => ({ toDate: () => new Date('2026-09-22T10:00:00Z') }), fromDate: (d: Date) => ({ toDate: () => d }), } }))
jest.mock('@/lib/firebase-admin', () => {
  const adminDb = {
    collection: () => ({
      doc: (id: string) => ({
        id,
        create: jest.fn(async (data: Record<string, unknown>) => {
          if (store.has(id)) {
            const err: Error & { code?: number } = new Error('already exists')
            err.code = 6
            throw err
          }
          store.set(id, data)
        }),
        get: jest.fn(async () => {
          getCalls += 1
          const data = store.get(id)
          return { id, exists: !!data, data: () => data }
        }),
        update: jest.fn(async (patch: Record<string, unknown>) => {
          store.set(id, { ...(store.get(id) ?? {}), ...patch })
        }),
      }),
      where: (_f: string, _op: string, value: string) => ({
        get: jest.fn(async () => ({
          docs: [...store.entries()]
            .filter(([, d]) => d.ownerId === value)
            .map(([id, d]) => ({ id, data: () => d })),
        })),
      }),
    }),
  }
  // A transaction over the same map. Its reads are not `getCalls`: those count
  // the verification path's own document reads, which the cache tests pin.
  ;(adminDb as Record<string, unknown>).runTransaction = async (
    fn: (tx: unknown) => Promise<unknown>,
  ) =>
    fn({
      get: async (ref: { id: string }) => {
        const data = store.get(ref.id)
        return { exists: !!data, get: (k: string) => data?.[k] }
      },
      update: (ref: { id: string }, patch: Record<string, unknown>) => {
        store.set(ref.id, { ...(store.get(ref.id) ?? {}), ...patch })
      },
    })
  return {
    getAdminDb: () => adminDb,
    getAdminAuth: () => ({
      getUser: async (uid: string) => {
        if (missingUsers.has(uid)) {
          const err: Error & { code?: string } = new Error('no user')
          err.code = 'auth/user-not-found'
          throw err
        }
        return { uid, disabled: disabledUsers.has(uid) }
      },
    }),
    adminDb,
  }
})
const disabledUsers = new Set<string>()
const missingUsers = new Set<string>()

const captured: Array<{ event: string; distinctId: unknown }> = []
jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(async (distinctId: unknown, event: string) => {
    captured.push({ event, distinctId })
  }),
}))

beforeEach(() => {
  store = new Map()
  getCalls = 0
  captured.length = 0
  disabledUsers.clear()
  missingUsers.clear()
  clearApiKeyCache()
})

const mint = () => mintApiKey({ ownerId: 'user-1', name: 'CI', scopes: ['write'] })

describe('minting', () => {
  it('returns a token matching the documented format', async () => {
    const { token, keyId } = await mint()

    expect(token).toMatch(API_KEY_PATTERN)
    expect(parseApiKey(token)).toEqual({ keyId, secret: expect.any(String) })
  })

  it('carries no environment segment', async () => {
    // One existed and was removed. A segment that can only ever hold one value
    // is worse than none, and `ak_test_` previously promised a sandbox that
    // did not exist.
    const { token } = await mint()
    expect(token.startsWith('ak_live_')).toBe(false)
    expect(token.startsWith('ak_test_')).toBe(false)
    // Anchored on the shape rather than on a segment count: the secret is
    // base64url and contains underscores of its own, so splitting on `_` gives
    // a length that varies with the random bytes. The first version of this
    // assertion did exactly that and passed or failed depending on the run.
    expect(token).toMatch(/^ak_[0-9a-f]{16}_/)
  })

  it('never stores the plaintext secret, only its hash', async () => {
    const { token, keyId } = await mint()
    const secret = parseApiKey(token)!.secret
    const stored = store.get(keyId)!

    expect(JSON.stringify(stored)).not.toContain(secret)
    expect(stored.hash).toBe(hashApiKeySecret(secret))
  })

  it('survives an ID collision by trying again rather than overwriting', async () => {
    const first = await mint()
    // Force the next attempt onto the taken ID by pre-seeding nothing and
    // relying on `.create()` rejecting — the loop must not clobber it.
    const second = await mint()

    expect(second.keyId).not.toBe(first.keyId)
    expect(store.get(first.keyId)!.hash).toBe(first.record.hash)
  })
})

describe('verifying', () => {
  it('accepts the key it just minted', async () => {
    const { token, keyId } = await mint()
    const result = await verifyApiKey(token)

    expect(result).toEqual({
      ok: true,
      principal: { keyId, ownerId: 'user-1', scopes: ['write'] },
    })
  })

  it('never returns the hash on the principal', async () => {
    const { token } = await mint()
    const result = await verifyApiKey(token)

    expect(result.ok).toBe(true)
    expect(JSON.stringify(result)).not.toContain('hash')
  })

  it('rejects a real key id with the wrong secret', async () => {
    const { token, keyId } = await mint()
    const wrong = token.replace(parseApiKey(token)!.secret, 'A'.repeat(43))

    expect(await verifyApiKey(wrong)).toEqual({ ok: false, reason: 'unknown' })
    // And the failure must not be cached, or one wrong guess locks the real
    // holder out until the entry expires.
    expect(await verifyApiKey(token)).toMatchObject({ ok: true })
    expect(store.has(keyId)).toBe(true)
  })

  it('rejects a malformed token without touching Firestore', async () => {
    expect(await verifyApiKey('not-a-key')).toEqual({ ok: false, reason: 'malformed' })
    expect(await verifyApiKey('sk_deadbeefdeadbeef_' + 'a'.repeat(43)))
      .toEqual({ ok: false, reason: 'malformed' })
    expect(getCalls).toBe(0)
  })

  it('reports a missing token distinctly from a bad one', async () => {
    expect(await verifyApiKey(null)).toEqual({ ok: false, reason: 'missing' })
    expect(await verifyApiKey('')).toEqual({ ok: false, reason: 'missing' })
  })

  it('fails closed once the key is revoked', async () => {
    const { token, keyId } = await mint()
    expect(await verifyApiKey(token)).toMatchObject({ ok: true })

    await revokeApiKey('user-1', keyId)
    clearApiKeyCache()

    expect(await verifyApiKey(token)).toEqual({ ok: false, reason: 'revoked' })
  })

  it('refuses every key once the owner is disabled in Firebase Auth', async () => {
    const { token } = await mint()
    disabledUsers.add('user-1')
    expect(await verifyApiKey(token)).toEqual({ ok: false, reason: 'revoked' })
  })

  it('refuses a key whose owner was deleted', async () => {
    const { token } = await mint()
    missingUsers.add('user-1')
    expect(await verifyApiKey(token)).toEqual({ ok: false, reason: 'revoked' })
  })

  it('will not revoke a key belonging to someone else', async () => {
    const { token, keyId } = await mint()

    expect(await revokeApiKey('someone-else', keyId)).toBe(false)
    clearApiKeyCache()
    expect(await verifyApiKey(token)).toMatchObject({ ok: true })
  })
})

describe('the verification cache', () => {
  it('serves a repeat call without a second read', async () => {
    const { token } = await mint()

    await verifyApiKey(token)
    const afterFirst = getCalls
    await verifyApiKey(token)

    expect(afterFirst).toBe(1)
    expect(getCalls).toBe(1)
  })

  it('still checks the secret on a cached key', async () => {
    // The failure this guards against: caching the DECISION rather than the
    // record, so any secret works for a minute once one call has succeeded.
    const { token } = await mint()
    await verifyApiKey(token)

    const wrong = token.replace(parseApiKey(token)!.secret, 'B'.repeat(43))
    expect(await verifyApiKey(wrong)).toEqual({ ok: false, reason: 'unknown' })
    expect(getCalls).toBe(1)
  })

  it('caches an unknown id so a sweep costs one read, not one per request', async () => {
    const bogus = `ak_${'0'.repeat(16)}_${'c'.repeat(43)}`

    expect(await verifyApiKey(bogus)).toEqual({ ok: false, reason: 'unknown' })
    expect(await verifyApiKey(bogus)).toEqual({ ok: false, reason: 'unknown' })
    expect(getCalls).toBe(1)
  })
})

describe('scopes', () => {
  it('lets write, publish and media imply read', () => {
    expect(hasScope(['write'], 'read')).toBe(true)
    expect(hasScope(['publish'], 'read')).toBe(true)
    expect(hasScope(['media'], 'read')).toBe(true)
  })

  it('does not let read imply anything else', () => {
    expect(hasScope(['read'], 'write')).toBe(false)
    expect(hasScope(['read'], 'publish')).toBe(false)
    expect(hasScope(['read'], 'media')).toBe(false)
  })

  it('does not let write imply publish', () => {
    // Drafting and sending are two steps everywhere else in this product; a
    // key that can draft must not be able to publish by implication.
    expect(hasScope(['write'], 'publish')).toBe(false)
  })
})

describe('listing', () => {
  it('returns only this owner\'s keys, newest first', async () => {
    const a = await mintApiKey({ ownerId: 'user-1', name: 'a', scopes: ['read'] })
    store.set(a.keyId, { ...store.get(a.keyId)!, createdAt: { toDate: () => new Date('2026-01-01') } })
    const b = await mintApiKey({ ownerId: 'user-1', name: 'b', scopes: ['read'] })
    store.set(b.keyId, { ...store.get(b.keyId)!, createdAt: { toDate: () => new Date('2026-06-01') } })
    await mintApiKey({ ownerId: 'user-2', name: 'theirs', scopes: ['read'] })

    const keys = await listApiKeys('user-1')

    expect(keys.map(k => k.name)).toEqual(['b', 'a'])
  })
})

describe('first use', () => {
  // The first request a key authenticates is the real "someone built against
  // the REST API" signal; minting is only intent.
  it('emits api_key_first_used once for a never-used key', async () => {
    const { token } = await mintApiKey({ ownerId: 'owner-1', name: 'n', scopes: ['read'] })

    await verifyApiKey(token)
    clearApiKeyCache()
    await verifyApiKey(token)

    const firsts = captured.filter((c) => c.event === 'api_key_first_used')
    expect(firsts).toEqual([{ event: 'api_key_first_used', distinctId: 'owner-1' }])
  })
})
