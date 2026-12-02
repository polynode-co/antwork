/**
 * #2829: a web reconnect must reach the connect route as a reconnect.
 *
 * Both reconnect buttons appended the Firebase ID token as `token`, which the
 * connect routes stopped reading in #1802. Every web reconnect came back 401,
 * went through sign-in to `?connect=<platform>` and restarted as a plain
 * connect, so the picker locked the expired account as "Already connected"
 * with 0 selected, and Connections flashed the "connect abandoned" toast on
 * the way through.
 */
import fs from 'fs'
import path from 'path'

jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => true) }))
jest.mock('@/lib/client-links/client-links', () => ({ resolveClientLinkToken: jest.fn(async () => null) }))

import type { User } from 'firebase/auth'
import { classifyClientFailure } from '@/lib/client-failure'
import { fetchConnectTicket, reauthConnectUrl } from '@/lib/socials/connect-ticket-client'
import { pickerConnectedIds } from '@/lib/socials/picker-connected-ids'

const REDIRECT =
  'https://antwork.io/api/socials/google_business/connect?workspaceId=ws1&userId=u1&reauthenticate=true&accountId=doc-gbp'

describe('reauthConnectUrl', () => {
  it('carries the ticket and keeps the reauth target', () => {
    const url = reauthConnectUrl(REDIRECT, 'tkt')
    expect(url.searchParams.get('ticket')).toBe('tkt')
    expect(url.searchParams.get('token')).toBeNull()
    expect(url.searchParams.get('reauthenticate')).toBe('true')
    expect(url.searchParams.get('accountId')).toBe('doc-gbp')
  })

  it('adds loginVia only when asked', () => {
    expect(reauthConnectUrl(REDIRECT, 't').searchParams.has('loginVia')).toBe(false)
    expect(reauthConnectUrl(REDIRECT, 't', { loginVia: 'unified' }).searchParams.get('loginVia')).toBe('unified')
  })

  // #3520: "Log in as @handle" after a reconnect came back as another account.
  it('asks for the login screen only when asked, keeping the reconnect', () => {
    expect(reauthConnectUrl(REDIRECT, 't').searchParams.has('switchAccount')).toBe(false)
    const url = reauthConnectUrl(REDIRECT, 't', { switchAccount: true })
    expect(url.searchParams.get('switchAccount')).toBe('true')
    expect(url.searchParams.get('reauthenticate')).toBe('true')
    expect(url.searchParams.get('accountId')).toBe('doc-gbp')
  })

  // A chat's reconnect restarted after its link expired keeps the chat origin.
  it('marks the chat origin only when asked', () => {
    expect(reauthConnectUrl(REDIRECT, 't').searchParams.has('origin')).toBe(false)
    const url = reauthConnectUrl(REDIRECT, 't', { chatOrigin: true })
    expect(url.searchParams.get('origin')).toBe('mcp')
    expect(url.searchParams.get('reauthenticate')).toBe('true')
  })

  it('is accepted by the connect route principal, not refused with the 401 that restarts a plain connect', async () => {
    process.env.MCP_CONNECT_SECRET = 'test-secret-value'
    const { mintConnectTicket } = await import('@/lib/socials/connect-ticket')
    const { resolveConnectPrincipal } = await import('@/lib/socials/connect-auth')
    const url = reauthConnectUrl(REDIRECT, mintConnectTicket('u1', 'ws1')!)
    await expect(resolveConnectPrincipal(url.searchParams)).resolves.toMatchObject({
      ok: true,
      principal: { userId: 'u1', workspaceId: 'ws1', surface: 'web' },
    })
  })
})

describe('fetchConnectTicket on a failed response (#3183)', () => {
  const user = { getIdToken: async () => 'id-token' } as unknown as User
  const answer = (status: number, body: unknown) =>
    ({ ok: status < 400, status, json: async () => body }) as Response
  const realFetch = global.fetch
  afterEach(() => {
    global.fetch = realFetch
  })

  it('asks once more after a gateway 502 and returns the ticket', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(answer(502, 'Bad Gateway'))
      .mockResolvedValueOnce(answer(200, { ticket: 'tkt' }))
    global.fetch = fetchMock as unknown as typeof fetch
    await expect(fetchConnectTicket(user, 'ws1', 0)).resolves.toBe('tkt')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('counts a second 502 by its status instead of filing an exception', async () => {
    const fetchMock = jest.fn().mockResolvedValue(answer(502, 'Bad Gateway'))
    global.fetch = fetchMock as unknown as typeof fetch
    const error = await fetchConnectTicket(user, 'ws1', 0).catch((e) => e)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(error.message).toBe('connect-ticket 502')
    expect(classifyClientFailure(error)).toEqual({ reason: 'api_502', report: false })
  })

  it("does not repeat the route's own verdict", async () => {
    const fetchMock = jest.fn().mockResolvedValue(answer(403, { error: 'Not a member of this workspace' }))
    global.fetch = fetchMock as unknown as typeof fetch
    const error = await fetchConnectTicket(user, 'ws1', 0).catch((e) => e)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(classifyClientFailure(error)).toEqual({ reason: 'api_403', report: false })
  })
})

describe('no client builds a connect URL with the ID token', () => {
  it.each(['src/components/workspace/socials-tab.tsx', 'src/components/socials/creator-reads-notice.tsx'])(
    '%s uses reauthConnectUrl',
    (file) => {
      const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8')
      expect(source).not.toMatch(/searchParams\.set\(\s*['"]token['"]/)
      expect(source).toContain('reauthConnectUrl(')
    }
  )
})

describe('the Google Business Profile picker on a reconnect', () => {
  const doc = (id: string, accountId: string) => ({ id, data: () => ({ accountId }) })
  const docs = [doc('doc-gbp', 'locations/111'), doc('doc-other', 'locations/222')]

  it('leaves the location being reconnected pickable', () => {
    expect(pickerConnectedIds(docs, 'doc-gbp')).toEqual(['locations/222'])
  })

  it('locks it on a plain connect, which is the dead end a lost reauth id produced', () => {
    expect(pickerConnectedIds(docs, undefined)).toEqual(['locations/111', 'locations/222'])
  })
})
