/**
 * Connecting accounts from a client link: `resolveConnectPrincipal` turns a
 * link with the `connect` scope into the workspace owner as principal, with
 * the link id for the state; the callbacks record the client from it
 * (`connectActorId`); and the proxy brings the callback's landing back to the
 * client's own pages (`clientConnectReturnPath`).
 */

const resolve = jest.fn()
jest.mock('@/lib/client-links/client-links', () => ({ resolveClientLinkToken: (...a: unknown[]) => resolve(...a) }))
jest.mock('@/lib/workspace-access', () => ({ isWorkspaceMember: jest.fn(async () => false) }))
jest.mock('@/lib/mcp-connect-token', () => ({ verifyMcpConnectToken: () => null }))
jest.mock('@/lib/socials/connect-ticket', () => ({ verifyConnectTicket: () => null }))

import { resolveConnectPrincipal } from '@/lib/socials/connect-auth'
import { clientActor, connectActorId, isClientActor } from '@/lib/client-links/actor'
import {
  clientConnectCookieValue,
  clientConnectReturnPath,
  parseClientConnectCookie,
} from '@/lib/client-links/connect-return'

const TOKEN = 'abcDEF123_-'.repeat(4)

describe('resolveConnectPrincipal with a client token', () => {
  beforeEach(() => resolve.mockReset())

  it('is the workspace owner, with the link id for the state', async () => {
    resolve.mockResolvedValue({ id: 'link1', workspaceId: 'ws1', ownerId: 'owner' })
    const auth = await resolveConnectPrincipal(new URLSearchParams({ clientToken: TOKEN }))
    expect(resolve).toHaveBeenCalledWith(TOKEN, 'connect')
    expect(auth).toEqual({
      ok: true,
      principal: { userId: 'owner', workspaceId: 'ws1', surface: 'client_link', clientLinkId: 'link1' },
    })
  })

  it('ignores a workspaceId in the query: the link names its own', async () => {
    resolve.mockResolvedValue({ id: 'link1', workspaceId: 'ws1', ownerId: 'owner' })
    const auth = await resolveConnectPrincipal(new URLSearchParams({ clientToken: TOKEN, workspaceId: 'victim' }))
    expect(auth.ok && auth.principal.workspaceId).toBe('ws1')
  })

  it('refuses a dead link, or one without the connect scope', async () => {
    resolve.mockResolvedValue(null)
    expect(await resolveConnectPrincipal(new URLSearchParams({ clientToken: TOKEN }))).toMatchObject({ ok: false, status: 403 })
  })
})

describe('connectActorId', () => {
  it('is the client for a state that carries a link id, the member otherwise', () => {
    expect(connectActorId({ userId: 'owner', clientLinkId: 'link1' })).toBe('client:link1')
    expect(connectActorId({ userId: 'member' })).toBe('member')
    // Nothing that is not a Firestore id becomes an actor.
    expect(connectActorId({ userId: 'member', clientLinkId: '../x' })).toBe('member')
    expect(isClientActor(clientActor('link1'))).toBe(true)
    expect(isClientActor('member')).toBe(false)
  })
})

describe('clientConnectReturnPath', () => {
  const cookie = clientConnectCookieValue({ workspaceId: 'ws1', locale: 'en', token: TOKEN })
  const at = (path: string, query: Record<string, string>, raw: string | null = cookie) =>
    clientConnectReturnPath(path, new URLSearchParams(query), raw)

  it('round-trips its cookie', () => {
    expect(parseClientConnectCookie(cookie)).toEqual({ workspaceId: 'ws1', locale: 'en', token: TOKEN })
    expect(parseClientConnectCookie('ws1.fr.' + TOKEN)).toBeNull()
    expect(parseClientConnectCookie('garbage')).toBeNull()
  })

  it('sends a success or an error to the connected page', () => {
    expect(at('/workspace/ws1/connections', { success: 'x_connected' })).toBe(`/client/${TOKEN}/connected?success=x_connected`)
    expect(at('/workspace/ws1/connections', { error: 'account_limit_reached', platform: 'x' })).toBe(
      `/client/${TOKEN}/connected?error=account_limit_reached&platform=x`
    )
    expect(at('/home', { error: 'invalid_state' })).toBe(`/client/${TOKEN}/connected?error=invalid_state`)
  })

  it('keeps the Facebook Pages a connect cut off, ids only', () => {
    expect(at('/workspace/ws1/connections', { success: 'facebook_connected', lostPages: 'a1,<b>,c3' })).toBe(
      `/client/${TOKEN}/connected?success=facebook_connected&lostPages=a1%2Cc3`
    )
    expect(at('/workspace/ws1/connections', { notice: 'facebook_no_new_page', lostPages: 'a1' })).toBe(
      `/client/${TOKEN}/connected?lostPages=a1`
    )
  })

  it('sends a picker to the client picker', () => {
    expect(at('/workspace/ws1/connections', { select: 'linkedin', sessionId: 'abc123' })).toBe(
      `/client/${TOKEN}/select?platform=linkedin&sessionId=abc123`
    )
    expect(at('/workspace/ws1/connections', { select: 'evil', sessionId: 'abc123' })).toBeNull()
  })

  it('keeps Spanish', () => {
    const es = clientConnectCookieValue({ workspaceId: 'ws1', locale: 'es', token: TOKEN })
    expect(at('/es/workspace/ws1/connections', { success: 'x_connected' }, es)).toBe(`/es/client/${TOKEN}/connected?success=x_connected`)
  })

  it('leaves everything else alone', () => {
    // No cookie: an ordinary member.
    expect(at('/workspace/ws1/connections', { success: 'x_connected' }, null)).toBeNull()
    // Another workspace: the owner testing their link, then using the app.
    expect(at('/workspace/ws2/connections', { success: 'x_connected' })).toBeNull()
    // No callback params: just opening Connections.
    expect(at('/workspace/ws1/connections', {})).toBeNull()
    expect(at('/workspace/ws1/posts', { success: 'x' })).toBeNull()
    // A param value that is not a code is dropped.
    expect(at('/workspace/ws1/connections', { error: '<script>' })).toBeNull()
  })
})
