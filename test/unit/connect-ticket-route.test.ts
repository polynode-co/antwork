import { NextRequest } from 'next/server'

const verify = jest.fn()
const member = jest.fn()
jest.mock('@/lib/firebase-admin', () => ({ verifyIdToken: (...a: unknown[]) => verify(...a) }))
jest.mock('@/lib/workspace-access', () => ({
  workspaceBillingOwner: jest.fn(async (_workspaceId: string, actorId: string) => actorId), isWorkspaceMember: (...a: unknown[]) => member(...a) }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

import { POST } from '@/app/api/socials/connect-ticket/route'
import { verifyConnectTicket } from '@/lib/socials/connect-ticket'

const call = (body: unknown, auth?: string) =>
  POST(
    new NextRequest('http://localhost/api/socials/connect-ticket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
      body: JSON.stringify(body),
    })
  )

beforeEach(() => {
  verify.mockReset()
  member.mockReset()
  process.env.MCP_CONNECT_SECRET = 'route-test-secret'
})

it('mints a ticket for a signed-in member, with the uid from the verified token', async () => {
  verify.mockResolvedValue({ uid: 'u1' })
  member.mockResolvedValue(true)
  const res = await call({ workspaceId: 'w1' }, 'Bearer id-token')
  expect(res.status).toBe(200)
  const { ticket } = await res.json()
  expect(verifyConnectTicket(ticket)).toMatchObject({ uid: 'u1', wid: 'w1' })
  expect(verify).toHaveBeenCalledWith('id-token', true) // checkRevoked
})

it('refuses without a header token, and for a revoked or disabled user', async () => {
  expect((await call({ workspaceId: 'w1' })).status).toBe(401)
  verify.mockRejectedValue(new Error('auth/id-token-revoked'))
  expect((await call({ workspaceId: 'w1' }, 'Bearer id-token')).status).toBe(401)
})

it('refuses a workspace the user is not in, and a malformed workspace id', async () => {
  verify.mockResolvedValue({ uid: 'u1' })
  member.mockResolvedValue(false)
  expect((await call({ workspaceId: 'w1' }, 'Bearer id-token')).status).toBe(403)
  expect((await call({ workspaceId: '../x' }, 'Bearer id-token')).status).toBe(400)
})

it('expires after two minutes', () => {
  const { mintConnectTicket } = jest.requireActual('@/lib/socials/connect-ticket')
  const t = mintConnectTicket('u1', 'w1', Date.now())
  expect(verifyConnectTicket(t, Date.now() + 119_000)).not.toBeNull()
  expect(verifyConnectTicket(t, Date.now() + 121_000)).toBeNull()
})
