/**
 * Which parked accounts `resume-checkout` settles.
 *
 * The banner and the dialog's "add" settle every parked account: the banner
 * says "N accounts waiting" and its button has to resolve N. A swap is the
 * exception. It disconnects one live account to free one slot for the account
 * the dialog is about, so it must settle that account alone. Settling all of
 * them priced the lot past the allowance and opened Checkout (2026-10-24): the
 * user lost the disconnected account and got nothing in its place.
 */

import { POST } from '@/app/api/socials/[accountId]/resume-checkout/route'
import { resolveSelectionBilling } from '@/lib/socials/provision-over-allowance'

const PARKED = ['acc-tiktok', 'acc-instagram']

const accountDoc = {
  get: async () => ({
    exists: true,
    data: () => ({
      ownerId: 'uid-1',
      billingState: 'pending_payment',
      workspaceId: 'ws-1',
      platform: 'tiktok',
    }),
  }),
  update: jest.fn(async () => undefined),
}
const pendingQuery = {
  where: () => pendingQuery,
  get: async () => ({ docs: PARKED.map((id) => ({ id })) }),
}

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: jest.fn(() => ({
    collection: () => ({ doc: () => accountDoc, where: () => pendingQuery }),
  })),
}))
jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => ({ userId: 'uid-1' })),
}))
jest.mock('@/lib/socials/provision-over-allowance', () => ({
  resolveSelectionBilling: jest.fn(async () => ({ outcome: 'activated' })),
}))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async () => new Response('{}', { status: 500 })),
}))

const resolve = resolveSelectionBilling as jest.Mock

const call = (body: unknown) =>
  POST(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { json: async () => body, headers: new Headers() } as any,
    { params: Promise.resolve({ accountId: 'acc-tiktok' }) }
  )

const settled = () => resolve.mock.calls[0]![0].pendingAccountIds

describe('POST /api/socials/[accountId]/resume-checkout', () => {
  beforeEach(() => jest.clearAllMocks())

  it('a swap settles only the swapped-in account', async () => {
    const res = await call({ trigger: 'paywall_swap' })
    expect(res.status).toBe(200)
    expect(settled()).toEqual(['acc-tiktok'])
  })

  it('the banner settles every parked account', async () => {
    await call(null)
    expect(settled()).toEqual(PARKED)
  })

  it("the dialog's add settles every parked account", async () => {
    await call({ trigger: 'paywall_prompt' })
    expect(settled()).toEqual(PARKED)
  })
})
