/**
 * Threads reconnects in place, like every other platform.
 *
 * `api/socials/[accountId]/reauthenticate` used to answer Threads with a 400
 * telling the user to disconnect and reconnect, and the attention banner hid
 * its Reconnect button. The Threads connect route reads `reauthenticate` +
 * `accountId` and its callback updates that exact document, so the refusal was
 * only ever withholding a flow that works. The MCP surface now hands out the
 * same link (`_build_reauth_url`).
 */

const verifyAuthAndSubscription = jest.fn()
const accountDoc = jest.fn()

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ get: () => accountDoc() }) }),
  }),
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthAndSubscription: (...a: unknown[]) => verifyAuthAndSubscription(...(a as [])),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(
    async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
      new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

import { POST } from '@/app/api/socials/[accountId]/reauthenticate/route'

const call = () =>
  POST(
    {
      url: 'https://antwork.test/api/socials/acc-1/reauthenticate?workspaceId=ws-1',
      nextUrl: { origin: 'https://antwork.test' },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any,
    { params: Promise.resolve({ accountId: 'acc-1' }) }
  )

beforeEach(() => {
  jest.clearAllMocks()
  verifyAuthAndSubscription.mockResolvedValue({ userId: 'user-1' })
})

it.each(['threads', 'linkedin'])('returns an in-place reauth link for %s', async (platform) => {
  accountDoc.mockResolvedValue({
    exists: true,
    id: 'acc-1',
    data: () => ({ platform, workspaceId: 'ws-1', ownerId: 'user-1' }),
  })

  const res = await call()
  const body = await res.json()

  expect(res.status).toBe(200)
  const url = new URL(body.redirectUrl)
  expect(url.pathname).toBe(`/api/socials/${platform}/connect`)
  expect(url.searchParams.get('reauthenticate')).toBe('true')
  expect(url.searchParams.get('accountId')).toBe('acc-1')
})
