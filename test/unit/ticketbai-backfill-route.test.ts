/**
 * POST /api/admin/ticketbai-invoices `{ backfill }`: the admin's backfill of
 * TicketBAI invoices (src/lib/billing/invoicing/ticketbai-backfill.ts). It
 * issues tax documents, so the route only ever runs it for real when asked in
 * so many words: anything but `dryRun: false` is a dry run.
 */
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({})))
const backfill = jest.fn()
jest.mock('@/lib/billing/invoicing/ticketbai-backfill', () => ({
  backfillTicketbaiInvoices: (...args: unknown[]) => backfill(...args),
}))
jest.mock('@/lib/billing/invoicing/ticketbai-invoicing', () => ({
  cancelChargeInvoice: jest.fn(),
  syncChargeInvoices: jest.fn(),
  ticketbaiInvoicesNeedingAction: jest.fn(async () => []),
}))
let admin = true
jest.mock('@/lib/admin-auth', () => ({ verifyAdminToken: () => admin }))
jest.mock('@/lib/billing/billing-off', () => ({ stripeSecretKey: () => 'sk_test_x' }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) => new Response(JSON.stringify(o.body ?? {}), { status: 500 })),
}))

import { POST } from '@/app/api/admin/ticketbai-invoices/route'
import { syncChargeInvoices } from '@/lib/billing/invoicing/ticketbai-invoicing'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const post = (body: unknown) => POST({ json: async () => body, headers: new Headers() } as any)
const options = () => backfill.mock.calls.at(-1)![1]

describe('POST /api/admin/ticketbai-invoices { backfill }', () => {
  beforeEach(() => {
    admin = true
    backfill.mockReset().mockResolvedValue({ dryRun: true, rows: [], summary: {} })
  })

  it('is a dry run unless dryRun is exactly false', async () => {
    for (const dryRun of [undefined, true, 'false', 0, null]) {
      expect((await post({ backfill: { from: '2026-10-16', dryRun } })).status).toBe(200)
      expect(options().dryRun).toBe(true)
    }
    await post({ backfill: { from: '2026-10-16', dryRun: false, limit: 5 } })
    expect(options()).toMatchObject({ dryRun: false, limit: 5 })
    expect(syncChargeInvoices).not.toHaveBeenCalled()
  })

  it('reads days as whole UTC days, both ends included, and leaves the end open when none is given', async () => {
    await post({ backfill: { from: '2026-10-16', to: '2026-12-14' } })
    expect(options().from.toISOString()).toBe('2026-10-16T00:00:00.000Z')
    expect(options().to.toISOString()).toBe('2026-12-14T23:59:59.000Z')
    await post({ backfill: { from: '2026-10-16T08:00:00Z' } })
    expect(options()).toMatchObject({ from: new Date('2026-10-16T08:00:00Z'), to: undefined })
  })

  it('refuses a range it cannot read, and runs nothing', async () => {
    for (const range of [{}, { from: 'yesterday' }, { from: '2026-12-14', to: '2026-10-16' }, { from: '2026-10-16', to: 'x' }, 'all', null]) {
      const res = await post({ backfill: range })
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'backfill_from_required' })
    }
    expect(backfill).not.toHaveBeenCalled()
  })

  it('needs the admin token, and says when invoicing is off', async () => {
    admin = false
    expect((await post({ backfill: { from: '2026-10-16', dryRun: false } })).status).toBe(401)
    expect(backfill).not.toHaveBeenCalled()
    admin = true
    backfill.mockResolvedValue({ error: 'not_configured' })
    expect((await post({ backfill: { from: '2026-10-16', dryRun: false } })).status).toBe(503)
  })
})
