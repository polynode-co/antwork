/**
 * "Sign out everywhere" (Settings › Security, `POST /api/user/sign-out-everywhere`).
 *
 * Pinned here, against a Firebase Auth that revokes the way the real one does
 * (an ID token signed in before the revocation is refused only when asked
 * with `checkRevoked`):
 * - after it, an ID token another browser still holds is refused on the
 *   sensitive routes, with the answer the browser signs out on, and a new
 *   sign-in works;
 * - every AI connection of the user is ended, on every client, and a consent
 *   approved but not yet exchanged is dropped; nobody else's is touched;
 * - API keys are not touched;
 * - the browser turns the refused answer into a sign-out, not an error.
 *
 * That an MCP client's old access and refresh tokens are then refused is the
 * agent service's side: `agent-service/tests/oauth/test_refresh_reuse.py`,
 * `TestSignedOutEverywhere`, against the same marks this route writes.
 */
import { NextRequest } from 'next/server'

type Doc = Record<string, unknown>
interface Stored {
  collection: string
  id: string
  data: Doc
}

const DELETE = Symbol('FieldValue.delete')
const docs: Stored[] = []
const touched: string[] = []
const captured: Array<{ user: string; event: string; props: Doc }> = []

/** token → who it is and when that session signed in (seconds). */
const sessions: Record<string, { uid: string; auth_time: number }> = {}
const validSince: Record<string, number> = {}
let clock = 1_000

const fakeAuth = {
  verifyIdToken: jest.fn(async (token: string, checkRevoked = false) => {
    const session = sessions[token]
    if (!session) throw Object.assign(new Error('bad token'), { code: 'auth/argument-error' })
    if (checkRevoked && session.auth_time < (validSince[session.uid] ?? 0)) {
      throw Object.assign(new Error('revoked'), { code: 'auth/id-token-revoked' })
    }
    return { uid: session.uid, email_verified: true, auth_time: session.auth_time }
  }),
  revokeRefreshTokens: jest.fn(async (uid: string) => {
    validSince[uid] = clock
  }),
}

const ts = (iso: string) => ({ toDate: () => new Date(iso) })
const FUTURE = ts('2099-01-01T00:00:00Z')

jest.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => DELETE } }))
jest.mock('@/lib/firebase-admin', () => {
  const refOf = (d: Stored) => ({ stored: d })
  const apply = (d: Stored, data: Doc) => {
    touched.push(`${d.collection}/${d.id}`)
    for (const [k, v] of Object.entries(data)) {
      if (v === DELETE) delete d.data[k]
      else d.data[k] = v
    }
  }
  const db = {
    collection: (name: string) => ({
      where: (field: string, _op: string, value: string) => ({
        get: async () => ({
          docs: docs
            .filter((d) => d.collection === name && d.data[field] === value)
            .map((d) => ({ id: d.id, ref: refOf(d), data: () => ({ ...d.data }) })),
        }),
      }),
      doc: (id: string) => {
        const found = docs.find((d) => d.collection === name && d.id === id)
        return {
          id,
          get: async () => ({ id, exists: !!found, data: () => found?.data }),
          update: async (data: Doc) => found && apply(found, data),
        }
      },
    }),
    getAll: async (...refs: Array<{ id: string }>) =>
      refs.map((ref) => {
        const found = docs.find((d) => d.collection === 'oauth_clients' && d.id === ref.id)
        return { id: ref.id, exists: !!found, data: () => found?.data }
      }),
    batch: () => {
      const queued: Array<() => void> = []
      return {
        update: (ref: { stored: Stored }, data: Doc) => queued.push(() => apply(ref.stored, data)),
        delete: (ref: { stored: Stored }) =>
          queued.push(() => {
            touched.push(`${ref.stored.collection}/${ref.stored.id}`)
            docs.splice(docs.indexOf(ref.stored), 1)
          }),
        commit: async () => queued.forEach((fn) => fn()),
      }
    },
  }
  return {
    adminDb: db,
    getAdminDb: () => db,
    getAdminAuth: () => fakeAuth,
    assertVerifiedEmail: <T extends { email_verified?: boolean }>(decoded: T) => {
      if (decoded.email_verified !== true) throw new Error('EMAIL_NOT_VERIFIED')
      return decoded
    },
  }
})
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/api-error', () => ({ serverErrorResponse: jest.fn((e: unknown) => { throw e }) }))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: jest.fn(async (user: string, event: string, props: Doc) => {
    captured.push({ user, event, props })
  }),
}))

import { POST as signOutEverywhere } from '@/app/api/user/sign-out-everywhere/route'
import { GET as listAiConnections } from '@/app/api/user/mcp-clients/route'
import { DELETE as revokeAiConnection } from '@/app/api/user/mcp-clients/[clientId]/route'
import { verifyAuthOrRespond } from '@/lib/api-auth'
import {
  SESSION_HEADER,
  SESSION_REVOKED,
  installRevokedSessionSignOut,
  isRevokedSessionError,
  resetRevokedSessionSignOut,
} from '@/lib/session-revoked'

const as = (token: string, method = 'GET') =>
  new NextRequest('https://antwork.io/api/x', { method, headers: { Authorization: `Bearer ${token}` } })

function put(collection: string, id: string, data: Doc) {
  docs.push({ collection, id, data })
}
function grant(id: string, user: string, client: string, extra: Doc = {}) {
  put('oauth_refresh_tokens', id, { user_id: user, client_id: client, scope: 'read write', expires_at: FUTURE, ...extra })
}
const doc = (collection: string, id: string) => docs.find((d) => d.collection === collection && d.id === id)?.data

beforeEach(() => {
  docs.length = 0
  touched.length = 0
  captured.length = 0
  for (const k of Object.keys(sessions)) delete sessions[k]
  for (const k of Object.keys(validSince)) delete validSince[k]
  clock = 1_000
  fakeAuth.verifyIdToken.mockClear()
  fakeAuth.revokeRefreshTokens.mockClear()
  // Two browsers signed in to the same account, and someone else's.
  sessions['this-browser'] = { uid: 'user-1', auth_time: 100 }
  sessions['other-browser'] = { uid: 'user-1', auth_time: 200 }
  sessions['someone-else'] = { uid: 'user-2', auth_time: 300 }
  jest.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => jest.restoreAllMocks())

describe('POST /api/user/sign-out-everywhere', () => {
  it('refuses the other browser’s ID token on the sensitive routes afterwards', async () => {
    grant('hash-1', 'user-1', 'c1')
    // Before: the other browser works.
    expect((await listAiConnections(as('other-browser'))).status).toBe(200)

    const res = await signOutEverywhere(as('this-browser', 'POST'))
    expect(res.status).toBe(200)
    expect(fakeAuth.revokeRefreshTokens).toHaveBeenCalledWith('user-1')

    const refused = [
      await listAiConnections(as('other-browser')),
      await revokeAiConnection(as('other-browser', 'DELETE'), { params: Promise.resolve({ clientId: 'c1' }) }),
      await signOutEverywhere(as('other-browser', 'POST')),
      await verifyAuthOrRespond(as('other-browser'), { checkRevoked: true }),
      // The browser that asked is signed out with the rest.
      await verifyAuthOrRespond(as('this-browser'), { checkRevoked: true }),
    ]
    for (const answer of refused) {
      const response = answer as Response
      expect(response.status).toBe(401)
      expect(response.headers.get(SESSION_HEADER)).toBe(SESSION_REVOKED)
      expect((await response.json()).code).toBe(SESSION_REVOKED)
    }
  })

  it('accepts a sign-in made after it, and leaves other accounts signed in', async () => {
    await signOutEverywhere(as('this-browser', 'POST'))

    clock = 2_000
    sessions['signed-in-again'] = { uid: 'user-1', auth_time: 2_000 }

    expect(await verifyAuthOrRespond(as('signed-in-again'), { checkRevoked: true })).toMatchObject({ userId: 'user-1' })
    expect(await verifyAuthOrRespond(as('someone-else'), { checkRevoked: true })).toMatchObject({ userId: 'user-2' })
  })

  it('checks revocation only where a route asks for it', async () => {
    await signOutEverywhere(as('this-browser', 'POST'))
    fakeAuth.verifyIdToken.mockClear()

    // An ordinary route pays no lookup; the ID token runs out within the hour.
    expect(await verifyAuthOrRespond(as('other-browser'))).toMatchObject({ userId: 'user-1' })
    expect(fakeAuth.verifyIdToken).toHaveBeenCalledWith('other-browser', false)
  })

  it('ends every AI connection of the user, on every client, and nobody else’s', async () => {
    const rotatedAt = ts('2026-12-02T00:00:00Z')
    grant('claude-old', 'user-1', 'claude', { revoked_at: rotatedAt, rotated_to: 'claude-head' })
    grant('claude-head', 'user-1', 'claude')
    grant('chatgpt-head', 'user-1', 'chatgpt')
    grant('theirs', 'user-2', 'claude')
    put('oauth_clients', 'claude', { client_name: 'Claude', last_active_user_id: 'user-1' })
    put('oauth_clients', 'chatgpt', { client_name: 'ChatGPT', last_active_user_id: 'user-2' })
    // Approved on the consent page, code not exchanged yet.
    put('oauth_auth_requests', 'code-mine', { user_id: 'user-1', client_id: 'cursor' })
    put('oauth_auth_requests', 'code-theirs', { user_id: 'user-2', client_id: 'cursor' })

    const res = await signOutEverywhere(as('this-browser', 'POST'))
    const body = await res.json()

    expect(body).toEqual({ signedOut: true, aiConnections: 2 })
    for (const id of ['claude-old', 'claude-head', 'chatgpt-head']) {
      // The marks the agent service refuses a refresh and an access token on.
      expect(doc('oauth_refresh_tokens', id)?.disconnected_at).toBeInstanceOf(Date)
      expect(doc('oauth_refresh_tokens', id)?.revoked_at).toBeTruthy()
      expect(doc('oauth_refresh_tokens', id)).not.toHaveProperty('rotated_to')
    }
    expect(doc('oauth_refresh_tokens', 'claude-old')?.revoked_at).toBe(rotatedAt)
    expect(doc('oauth_auth_requests', 'code-mine')).toBeUndefined()

    // Someone else's grant, pending consent and "last used by" stamp stay.
    expect(doc('oauth_refresh_tokens', 'theirs')).toEqual({ user_id: 'user-2', client_id: 'claude', scope: 'read write', expires_at: FUTURE })
    expect(doc('oauth_auth_requests', 'code-theirs')).toBeDefined()
    expect(doc('oauth_clients', 'claude')).not.toHaveProperty('last_active_user_id')
    expect(doc('oauth_clients', 'chatgpt')?.last_active_user_id).toBe('user-2')
    expect(touched.some((path) => path.includes('theirs'))).toBe(false)

    expect(captured).toEqual([{ user: 'user-1', event: 'signed_out_everywhere', props: { ai_connections: 2 } }])
    expect(JSON.stringify(body)).not.toMatch(/claude-head|chatgpt-head/)
  })

  it('leaves API keys alone', async () => {
    put('api_keys', 'key-1', { userId: 'user-1', user_id: 'user-1', keyHash: 'h' })
    grant('hash-1', 'user-1', 'c1')

    await signOutEverywhere(as('this-browser', 'POST'))

    expect(doc('api_keys', 'key-1')).toEqual({ userId: 'user-1', user_id: 'user-1', keyHash: 'h' })
    expect(touched.some((path) => path.startsWith('api_keys/'))).toBe(false)
  })

  it('works with no AI connection at all', async () => {
    const res = await signOutEverywhere(as('this-browser', 'POST'))
    expect(await res.json()).toEqual({ signedOut: true, aiConnections: 0 })
    expect(fakeAuth.revokeRefreshTokens).toHaveBeenCalledWith('user-1')
  })

  it('does not revoke the session when ending the AI connections failed', async () => {
    grant('hash-1', 'user-1', 'c1')
    const boom = new Error('firestore down')
    const original = docs.find((d) => d.id === 'hash-1')!
    Object.defineProperty(original, 'data', { get: () => { throw boom }, configurable: true })

    await expect(signOutEverywhere(as('this-browser', 'POST'))).rejects.toBe(boom)
    // The person still holds a session to try again with.
    expect(fakeAuth.revokeRefreshTokens).not.toHaveBeenCalled()
  })
})

describe('a revoked session', () => {
  it('is what Firebase calls a revoked token, a disabled user or a deleted one', () => {
    expect(isRevokedSessionError({ code: 'auth/id-token-revoked' })).toBe(true)
    expect(isRevokedSessionError({ code: 'auth/user-disabled' })).toBe(true)
    expect(isRevokedSessionError({ code: 'auth/user-not-found' })).toBe(true)
    expect(isRevokedSessionError({ code: 'auth/id-token-expired' })).toBe(false)
    expect(isRevokedSessionError(new Error('x'))).toBe(false)
    expect(isRevokedSessionError(null)).toBe(false)
  })

  it('answers an expired or malformed token as before, without the sign-out header', async () => {
    const response = (await verifyAuthOrRespond(as('not-a-token'), { checkRevoked: true })) as Response
    expect(response.status).toBe(401)
    expect(response.headers.get(SESSION_HEADER)).toBeNull()
    expect(await response.json()).toEqual({ error: 'Unauthorized - Invalid token' })
  })
})

describe('the browser', () => {
  let next: Response
  let signedOut = 0

  beforeEach(() => {
    resetRevokedSessionSignOut()
    signedOut = 0
    ;(globalThis as unknown as { window: unknown }).window = {
      location: { origin: 'https://antwork.io' },
      fetch: async () => next,
    }
    installRevokedSessionSignOut(() => {
      signedOut += 1
    })
  })
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window
  })

  const call = async (url: string, res: Response) => {
    next = res
    return (globalThis as unknown as { window: { fetch: typeof fetch } }).window.fetch(url)
  }
  const revoked = () =>
    new Response(JSON.stringify({ error: 'Unauthorized - Signed out', code: SESSION_REVOKED }), {
      status: 401,
      headers: { 'content-type': 'application/json', [SESSION_HEADER]: SESSION_REVOKED },
    })

  it('signs out when a route says the session was revoked, and hands the response back untouched', async () => {
    const res = await call('/api/billing/pro/checkout', revoked())
    expect(signedOut).toBe(1)
    expect(res.status).toBe(401)
    expect((await res.json()).code).toBe(SESSION_REVOKED)
  })

  it('stays signed in on any other answer', async () => {
    await call('/api/user/api-keys', new Response('{}', { status: 401 }))
    await call('/api/user/api-keys', new Response('{}', { status: 200, headers: { [SESSION_HEADER]: SESSION_REVOKED } }))
    await call('/api/posts/create', new Response('{}', { status: 500 }))
    // Another origin cannot sign the person out with a header.
    await call('https://example.com/api/x', revoked())
    await call('/not-api', revoked())
    expect(signedOut).toBe(0)
  })
})
