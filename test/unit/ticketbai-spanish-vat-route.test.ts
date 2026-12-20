/**
 * POST /api/admin/ticketbai-invoices `{ chargeId, asSpanishVat: true }`: the
 * admin's option to invoice a charge held for another EU country's VAT with
 * Spanish VAT on the same total
 * (src/lib/billing/invoicing/foreign-vat-as-spanish.ts). It is never the
 * default: without the flag the route runs the charge as it always did.
 */
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({})))
const asSpanish = jest.fn()
jest.mock('@/lib/billing/invoicing/foreign-vat-as-spanish', () => ({
  invoiceHeldChargeAsSpanishVat: (...args: unknown[]) => asSpanish(...args),
}))
jest.mock('@/lib/billing/invoicing/ticketbai-backfill', () => ({ backfillTicketbaiInvoices: jest.fn() }))
jest.mock('@/lib/billing/invoicing/ticketbai-invoicing', () => ({
  cancelChargeInvoice: jest.fn(),
  syncChargeInvoices: jest.fn(async () => ({ outcome: 'needs_attention', sent: 0 })),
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
const planned = { type: 'simplified', series: 'S', number: null, lines: [], total: 11.9, note: null, status: null, emailSkipped: false }

describe('POST /api/admin/ticketbai-invoices { asSpanishVat }', () => {
  beforeEach(() => {
    admin = true
    asSpanish.mockReset().mockResolvedValue({ chargeId: 'ch_1', dryRun: true, invoice: planned })
    ;(syncChargeInvoices as jest.Mock).mockClear()
  })

  it('previews only when dryRun is exactly true, and answers the planned invoice', async () => {
    const res = await post({ chargeId: 'ch_1', asSpanishVat: true, dryRun: true })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ chargeId: 'ch_1', dryRun: true, invoice: planned })
    expect(asSpanish.mock.calls.at(-1)!.slice(1)).toEqual(['ch_1', { dryRun: true }])
    for (const dryRun of [undefined, false, 'true', 1]) {
      await post({ chargeId: 'ch_1', asSpanishVat: true, dryRun })
      expect(asSpanish.mock.calls.at(-1)![2]).toEqual({ dryRun: false })
    }
    expect(syncChargeInvoices).not.toHaveBeenCalled()
  })

  it('answers a refusal as a 400 with its code', async () => {
    asSpanish.mockResolvedValue({ refused: 'not_other_eu_vat', detail: 'The charge is invoiced already' })
    const res = await post({ chargeId: 'ch_1', asSpanishVat: true })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'not_other_eu_vat', detail: 'The charge is invoiced already' })
    asSpanish.mockResolvedValue({ refused: 'still_needs_attention', reason: 'simplified_over_limit', detail: 'x' })
    expect(await (await post({ chargeId: 'ch_1', asSpanishVat: true })).json()).toEqual({ error: 'still_needs_attention', reason: 'simplified_over_limit', detail: 'x' })
  })

  it('needs a charge id and the admin token, and says when invoicing is off or the run failed', async () => {
    for (const chargeId of [undefined, 'in_1', 'ch_1; drop', 7]) {
      const res = await post({ chargeId, asSpanishVat: true })
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'chargeId_required' })
    }
    expect(asSpanish).not.toHaveBeenCalled()
    admin = false
    expect((await post({ chargeId: 'ch_1', asSpanishVat: true })).status).toBe(401)
    expect(asSpanish).not.toHaveBeenCalled()
    admin = true
    asSpanish.mockResolvedValue({ error: 'not_configured' })
    expect((await post({ chargeId: 'ch_1', asSpanishVat: true })).status).toBe(503)
    asSpanish.mockRejectedValue(new Error('down'))
    const failed = await post({ chargeId: 'ch_1', asSpanishVat: true })
    expect(failed.status).toBe(500)
    expect(await failed.json()).toEqual({ error: 'as_spanish_vat_failed', message: 'down' })
  })

  it('leaves the default alone: without the flag the charge is run as before, with no option of the kind', async () => {
    for (const body of [{ chargeId: 'ch_1' }, { chargeId: 'ch_1', asSpanishVat: false }, { chargeId: 'ch_1', asSpanishVat: 'true' }, { chargeId: 'ch_1', dryRun: true }]) {
      expect((await post(body)).status).toBe(200)
    }
    expect(asSpanish).not.toHaveBeenCalled()
    expect((syncChargeInvoices as jest.Mock).mock.calls.map((c) => c.slice(1))).toEqual(Array(4).fill(['ch_1', {}, { resendRejected: false }]))
  })
})
