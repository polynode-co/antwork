/**
 * GET /api/billing/invoices (#3321): the signed-in user's own Stripe
 * invoices, paged. The customer comes from the caller's user document and
 * nothing in the request can name another one; with no Stripe customer the
 * answer is empty and Stripe is never called. The TicketBAI documents and
 * their PDF route reach customers only where TICKETBAI_CUSTOMER_DOCUMENTS=on.
 */

const list = jest.fn()
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ invoices: { list } })))

let users: Record<string, Record<string, unknown> | undefined> = {}
const docFor = jest.fn((id: string) => ({ get: async () => ({ data: () => users[id] }) }))
// One accepted TicketBAI invoice of cus_A's charge ch_1, paid by in_1.
const ticketbaiRecord = {
  chargeId: 'ch_1',
  stripeInvoiceId: 'in_1',
  customerId: 'cus_A',
  locale: 'en',
  buyer: null,
  invoice: { series: 'F', number: '2026-000001', status: 'accepted', corrects: null, total: 22.99 },
  correctives: {},
}
const ticketbaiQuery = jest.fn(async () => ({ docs: [{ id: 'ch_1', data: () => ticketbaiRecord }] }))
const ticketbaiDoc = jest.fn((id: string) => ({ get: async () => ({ exists: id === 'ch_1', data: () => ticketbaiRecord }) }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) =>
      name === 'ticketbai_invoices' ? { where: () => ({ get: ticketbaiQuery }), doc: ticketbaiDoc } : { doc: docFor },
  }),
}))
const renderInvoicePdf = jest.fn(async () => new Uint8Array([37, 80, 68, 70]))
jest.mock('@/lib/billing/invoicing/invoice-pdf', () => ({
  renderInvoicePdf: (...args: unknown[]) => (renderInvoicePdf as (...a: unknown[]) => unknown)(...args),
  documentFileName: () => 'F-2026-000001.pdf',
}))
let caller = 'uid-a'
jest.mock('@/lib/api-auth', () => ({
  verifyAuthOrRespond: jest.fn(async () => ({ userId: caller })),
}))
jest.mock('@/lib/stripe-retry', () => ({ retryStripeCall: (fn: () => unknown) => fn() }))
jest.mock('@/lib/api-error', () => ({
  serverErrorResponse: jest.fn(async (_e: unknown, _s: string, o: { body?: unknown } = {}) =>
    new Response(JSON.stringify(o.body ?? {}), { status: 500 })
  ),
}))

import { GET } from '@/app/api/billing/invoices/route'
import { GET as GET_PDF } from '@/app/api/billing/invoices/[chargeId]/pdf/route'
import { verifyAuthOrRespond } from '@/lib/api-auth'

function invoice(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    number: `NUM-${id}`,
    status: 'paid',
    created: 1_764_000_000,
    effective_at: 1_764_000_000,
    total: 2299,
    currency: 'eur',
    description: null,
    lines: { data: [{ description: '1 × Pro (at €19.00 / month)' }] },
    invoice_pdf: `https://pay.stripe.com/invoice/${id}/pdf`,
    hosted_invoice_url: `https://invoice.stripe.com/i/${id}`,
    ...over,
  }
}

const get = (query = '') =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  GET({ nextUrl: new URL(`https://antwork.io/api/billing/invoices${query}`), headers: new Headers() } as any)

beforeEach(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test_x'
  delete process.env.TICKETBAI_CUSTOMER_DOCUMENTS
  list.mockReset()
  ticketbaiQuery.mockClear()
  renderInvoicePdf.mockClear()
  ;(verifyAuthOrRespond as jest.Mock).mockClear()
  caller = 'uid-a'
  users = { 'uid-a': { stripeCustomerId: 'cus_A' }, 'uid-b': { stripeCustomerId: 'cus_B' }, 'uid-free': {} }
})

describe('GET /api/billing/invoices', () => {
  it("lists only the caller's own customer, whatever the query says", async () => {
    list.mockResolvedValue({ data: [invoice('in_1')], has_more: false })
    const res = await get('?customer=cus_B&limit=10')
    expect(res.status).toBe(200)
    expect(list).toHaveBeenCalledTimes(1)
    expect(list.mock.calls[0][0]).toEqual({ customer: 'cus_A', limit: 10 })
    const body = await res.json()
    expect(body.invoices).toEqual([
      {
        id: 'in_1',
        number: 'NUM-in_1',
        date: new Date(1_764_000_000 * 1000).toISOString(),
        description: '1 × Pro (at €19.00 / month)',
        total: 2299,
        currency: 'eur',
        status: 'paid',
        pdfUrl: 'https://pay.stripe.com/invoice/in_1/pdf',
        hostedUrl: 'https://invoice.stripe.com/i/in_1',
      },
    ])
    expect(docFor).toHaveBeenCalledWith('uid-a')
  })

  it('answers empty without calling Stripe when there is no Stripe customer', async () => {
    caller = 'uid-free'
    const res = await get()
    expect(await res.json()).toEqual({ invoices: [], hasMore: false, nextCursor: null })
    expect(list).not.toHaveBeenCalled()
  })

  it('pages with starting_after and hands back the next cursor', async () => {
    list.mockResolvedValueOnce({ data: [invoice('in_3'), invoice('in_2')], has_more: true })
    const first = await (await get('?limit=2')).json()
    expect(first.hasMore).toBe(true)
    expect(first.nextCursor).toBe('in_2')

    list.mockResolvedValueOnce({ data: [invoice('in_1')], has_more: false })
    const second = await (await get(`?limit=2&starting_after=${first.nextCursor}`)).json()
    expect(list.mock.calls[1][0]).toEqual({ customer: 'cus_A', limit: 2, starting_after: 'in_2' })
    expect(second.invoices.map((i: { id: string }) => i.id)).toEqual(['in_1'])
    expect(second.nextCursor).toBeNull()
  })

  it('ignores a cursor that is not an invoice id and clamps the page size', async () => {
    list.mockResolvedValue({ data: [], has_more: false })
    await get('?starting_after=cus_B&limit=1000')
    expect(list.mock.calls[0][0]).toEqual({ customer: 'cus_A', limit: 50 })
  })

  it('leaves drafts out but keeps one-off and void invoices, and moves past an all-draft page', async () => {
    list.mockResolvedValue({
      data: [
        invoice('in_d', { status: 'draft', number: null, invoice_pdf: null }),
        invoice('in_x', { lines: { data: [{ description: 'X post credits' }] } }),
        invoice('in_v', { status: 'void' }),
      ],
      has_more: true,
    })
    const body = await (await get()).json()
    expect(body.invoices.map((i: { id: string; status: string }) => [i.id, i.status])).toEqual([
      ['in_x', 'paid'],
      ['in_v', 'void'],
    ])
    expect(body.invoices[0].description).toBe('X post credits')
    expect(body.nextCursor).toBe('in_v')
  })

  it('treats a customer Stripe no longer has as no invoices', async () => {
    list.mockRejectedValue(Object.assign(new Error('No such customer'), { code: 'resource_missing' }))
    expect(await (await get()).json()).toEqual({ invoices: [], hasMore: false, nextCursor: null })
  })

  it('reports any other Stripe failure as a 500', async () => {
    list.mockRejectedValue(new Error('boom'))
    expect((await get()).status).toBe(500)
  })

  it('lists Stripe invoices only, without the TicketBAI documents, by default', async () => {
    list.mockResolvedValue({ data: [invoice('in_1')], has_more: false })
    const body = await (await get()).json()
    expect(body.invoices[0]).not.toHaveProperty('taxDocuments')
    expect(body.invoices[0]).toMatchObject({ pdfUrl: 'https://pay.stripe.com/invoice/in_1/pdf', hostedUrl: 'https://invoice.stripe.com/i/in_1' })
    expect(ticketbaiQuery).not.toHaveBeenCalled()
  })

  it('adds the TicketBAI documents where TICKETBAI_CUSTOMER_DOCUMENTS is on', async () => {
    process.env.TICKETBAI_CUSTOMER_DOCUMENTS = 'on'
    list.mockResolvedValue({ data: [invoice('in_1')], has_more: false })
    const body = await (await get()).json()
    expect(body.invoices[0].taxDocuments).toEqual([{ chargeId: 'ch_1', doc: 'invoice', label: 'F 2026-000001', corrective: false }])
  })
})

describe('GET /api/billing/invoices/[chargeId]/pdf', () => {
  const getPdf = (chargeId: string) =>
    GET_PDF(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { nextUrl: new URL(`https://antwork.io/api/billing/invoices/${chargeId}/pdf`), headers: new Headers() } as any,
      { params: Promise.resolve({ chargeId }) }
    )

  it('is a 404 for everyone by default, before reading anything', async () => {
    const res = await getPdf('ch_1')
    expect(res.status).toBe(404)
    expect(verifyAuthOrRespond).not.toHaveBeenCalled()
    expect(renderInvoicePdf).not.toHaveBeenCalled()
  })

  it("serves the caller's own accepted document where TICKETBAI_CUSTOMER_DOCUMENTS is on", async () => {
    process.env.TICKETBAI_CUSTOMER_DOCUMENTS = 'on'
    const res = await getPdf('ch_1')
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    caller = 'uid-b'
    expect((await getPdf('ch_1')).status).toBe(404)
  })
})
